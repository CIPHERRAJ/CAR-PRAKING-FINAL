from fastapi import FastAPI, HTTPException, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr
from passlib.context import CryptContext
from jose import JWTError, jwt
from datetime import datetime, timedelta
import os
import uuid
import razorpay
from typing import Optional, List
import json

app = FastAPI(title="ParkEase - Online Parking System")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# MongoDB connection
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
client = AsyncIOMotorClient(MONGO_URL)
db = client.parking_system

# Security
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()
SECRET_KEY = "your-secret-key-change-in-production"
ALGORITHM = "HS256"

# Razorpay client (using test credentials for now)
RAZORPAY_KEY_ID = os.environ.get("RAZORPAY_KEY_ID", "rzp_test_1DP5mmOlF5G5ag")
RAZORPAY_KEY_SECRET = os.environ.get("RAZORPAY_KEY_SECRET", "thisissupersecret")
razorpay_client = razorpay.Client(auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET))

# Pydantic models
class UserCreate(BaseModel):
    name: str
    email: EmailStr
    phone: str
    password: str
    role: str = "user"

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class BookingCreate(BaseModel):
    slot_id: str
    hours: int
    amount: int  # in paise

class SlotUpdate(BaseModel):
    status: str  # "available", "occupied", "maintenance"

class RoleUpdate(BaseModel):
    user_id: str
    new_role: str

# Helper functions
def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(hours=24)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def hash_password(password: str):
    return pwd_context.hash(password)

def verify_password(plain_password: str, hashed_password: str):
    return pwd_context.verify(plain_password, hashed_password)

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        token = credentials.credentials
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        email = payload.get("sub")
        if email is None:
            raise HTTPException(status_code=401, detail="Invalid token")
        user = await db.users.find_one({"email": email})
        if user is None:
            raise HTTPException(status_code=401, detail="User not found")
        return user
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

# Initialize parking slots on startup
@app.on_event("startup")
async def init_parking_slots():
    # Check if slots already exist
    existing_slots = await db.parking_slots.count_documents({})
    if existing_slots == 0:
        # Create 60 parking slots across 3 levels
        slots = []
        for level in ["Ground Floor", "First Floor", "Second Floor"]:
            for i in range(1, 21):  # 20 slots per level
                slot_id = str(uuid.uuid4())
                slots.append({
                    "id": slot_id,
                    "slot_number": f"{level[0]}{i:02d}",
                    "level": level,
                    "status": "available",
                    "location": f"{level}, Row {(i-1)//5 + 1}",
                    "hourly_rate": 50  # ₹50 per hour
                })
        await db.parking_slots.insert_many(slots)
        print("Initialized parking slots")
    
    # Create admin user if doesn't exist
    admin_exists = await db.users.find_one({"role": "admin"})
    if not admin_exists:
        admin_user = {
            "id": str(uuid.uuid4()),
            "name": "Admin User",
            "email": "admin@parkeasy.com",
            "phone": "+91-9999999999",
            "password_hash": hash_password("admin123"),
            "role": "admin",
            "created_at": datetime.utcnow()
        }
        await db.users.insert_one(admin_user)
        print("Created admin user: admin@parkeasy.com / admin123")

# Auth endpoints
@app.post("/api/auth/register")
async def register(user: UserCreate):
    # Check if user exists
    existing_user = await db.users.find_one({"email": user.email})
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    # Create new user
    user_id = str(uuid.uuid4())
    user_data = {
        "id": user_id,
        "name": user.name,
        "email": user.email,
        "phone": user.phone,
        "password_hash": hash_password(user.password),
        "role": user.role,
        "created_at": datetime.utcnow()
    }
    
    await db.users.insert_one(user_data)
    token = create_access_token({"sub": user.email, "role": user.role})
    
    return {
        "message": "User registered successfully",
        "token": token,
        "user": {
            "id": user_id,
            "name": user.name,
            "email": user.email,
            "role": user.role
        }
    }

@app.post("/api/auth/login")
async def login(user_login: UserLogin):
    user = await db.users.find_one({"email": user_login.email})
    if not user or not verify_password(user_login.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    
    token = create_access_token({"sub": user["email"], "role": user["role"]})
    return {
        "message": "Login successful",
        "token": token,
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
            "role": user["role"]
        }
    }

# Parking slots endpoints
@app.get("/api/slots")
async def get_all_slots():
    slots = []
    async for slot in db.parking_slots.find({}):
        slot["_id"] = str(slot["_id"])
        slots.append(slot)
    return {"slots": slots}

@app.get("/api/slots/available")
async def get_available_slots():
    slots = []
    async for slot in db.parking_slots.find({"status": "available"}):
        slot["_id"] = str(slot["_id"])
        slots.append(slot)
    return {"slots": slots}

@app.put("/api/slots/{slot_id}")
async def update_slot_status(slot_id: str, slot_update: SlotUpdate, current_user: dict = Depends(get_current_user)):
    if current_user["role"] not in ["admin", "staff"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    result = await db.parking_slots.update_one(
        {"id": slot_id},
        {"$set": {"status": slot_update.status}}
    )
    
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Slot not found")
    
    return {"message": "Slot status updated successfully"}

# Booking endpoints
@app.post("/api/bookings/create-order")
async def create_booking_order(booking: BookingCreate, current_user: dict = Depends(get_current_user)):
    # Check if slot is available
    slot = await db.parking_slots.find_one({"id": booking.slot_id})
    if not slot:
        raise HTTPException(status_code=404, detail="Slot not found")
    if slot["status"] != "available":
        raise HTTPException(status_code=400, detail="Slot not available")
    
    # Create Razorpay order
    try:
        razor_order = razorpay_client.order.create({
            "amount": booking.amount,
            "currency": "INR",
            "payment_capture": 1
        })
        
        # Create booking record
        booking_id = str(uuid.uuid4())
        booking_data = {
            "id": booking_id,
            "user_id": current_user["id"],
            "slot_id": booking.slot_id,
            "booking_time": datetime.utcnow(),
            "end_time": datetime.utcnow() + timedelta(hours=booking.hours),
            "hours": booking.hours,
            "amount": booking.amount,
            "razorpay_order_id": razor_order["id"],
            "payment_status": "pending",
            "status": "active"
        }
        
        await db.bookings.insert_one(booking_data)
        
        return {
            "booking_id": booking_id,
            "order_id": razor_order["id"],
            "amount": razor_order["amount"],
            "currency": razor_order["currency"]
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create order: {str(e)}")

@app.post("/api/bookings/confirm")
async def confirm_booking(request: Request):
    data = await request.json()
    payment_id = data.get("razorpay_payment_id")
    order_id = data.get("razorpay_order_id")
    signature = data.get("razorpay_signature")
    
    # Find booking by order_id
    booking = await db.bookings.find_one({"razorpay_order_id": order_id})
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    
    # Update booking and slot status
    await db.bookings.update_one(
        {"id": booking["id"]},
        {"$set": {
            "payment_status": "completed",
            "razorpay_payment_id": payment_id,
            "confirmed_at": datetime.utcnow()
        }}
    )
    
    await db.parking_slots.update_one(
        {"id": booking["slot_id"]},
        {"$set": {"status": "occupied"}}
    )
    
    return {"message": "Booking confirmed successfully"}

@app.get("/api/bookings/my")
async def get_my_bookings(current_user: dict = Depends(get_current_user)):
    bookings = []
    async for booking in db.bookings.find({"user_id": current_user["id"]}):
        booking["_id"] = str(booking["_id"])
        # Get slot details
        slot = await db.parking_slots.find_one({"id": booking["slot_id"]})
        if slot:
            booking["slot_details"] = {
                "slot_number": slot["slot_number"],
                "level": slot["level"],
                "location": slot["location"]
            }
        bookings.append(booking)
    return {"bookings": bookings}

# Admin endpoints
@app.get("/api/admin/dashboard")
async def get_admin_dashboard(current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    # Get statistics
    total_slots = await db.parking_slots.count_documents({})
    occupied_slots = await db.parking_slots.count_documents({"status": "occupied"})
    available_slots = await db.parking_slots.count_documents({"status": "available"})
    
    total_bookings = await db.bookings.count_documents({})
    active_bookings = await db.bookings.count_documents({"status": "active", "payment_status": "completed"})
    
    # Calculate total revenue
    revenue_pipeline = [
        {"$match": {"payment_status": "completed"}},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}}
    ]
    revenue_result = await db.bookings.aggregate(revenue_pipeline).to_list(1)
    total_revenue = revenue_result[0]["total"] if revenue_result else 0
    
    return {
        "stats": {
            "total_slots": total_slots,
            "occupied_slots": occupied_slots,
            "available_slots": available_slots,
            "total_bookings": total_bookings,
            "active_bookings": active_bookings,
            "total_revenue": total_revenue / 100  # Convert paise to rupees
        }
    }

@app.get("/api/admin/bookings")
async def get_all_bookings(current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    bookings = []
    async for booking in db.bookings.find({}).sort("booking_time", -1):
        booking["_id"] = str(booking["_id"])
        # Get user and slot details
        user = await db.users.find_one({"id": booking["user_id"]})
        slot = await db.parking_slots.find_one({"id": booking["slot_id"]})
        
        if user:
            booking["user_details"] = {"name": user["name"], "email": user["email"]}
        if slot:
            booking["slot_details"] = {
                "slot_number": slot["slot_number"],
                "level": slot["level"]
            }
        bookings.append(booking)
    
    return {"bookings": bookings}

@app.get("/api/admin/users")
async def get_all_users(current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    users = []
    async for user in db.users.find({}):
        user["_id"] = str(user["_id"])
        del user["password_hash"]  # Don't send password hash
        users.append(user)
    
    return {"users": users}

@app.put("/api/admin/users/role")
async def update_user_role(role_update: RoleUpdate, current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    result = await db.users.update_one(
        {"id": role_update.user_id},
        {"$set": {"role": role_update.new_role}}
    )
    
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    
    return {"message": "User role updated successfully"}

@app.get("/api/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.utcnow()}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)