import requests
import sys
from datetime import datetime
import json

class ParkEaseAPITester:
    def __init__(self, base_url="https://parkmate-13.preview.emergentagent.com"):
        self.base_url = base_url
        self.token = None
        self.user_data = None
        self.tests_run = 0
        self.tests_passed = 0

    def run_test(self, name, method, endpoint, expected_status, data=None, headers=None):
        """Run a single API test"""
        url = f"{self.base_url}/{endpoint}"
        test_headers = {'Content-Type': 'application/json'}
        
        if self.token:
            test_headers['Authorization'] = f'Bearer {self.token}'
        
        if headers:
            test_headers.update(headers)

        self.tests_run += 1
        print(f"\n🔍 Testing {name}...")
        print(f"   URL: {url}")
        
        try:
            if method == 'GET':
                response = requests.get(url, headers=test_headers, timeout=10)
            elif method == 'POST':
                response = requests.post(url, json=data, headers=test_headers, timeout=10)
            elif method == 'PUT':
                response = requests.put(url, json=data, headers=test_headers, timeout=10)

            success = response.status_code == expected_status
            if success:
                self.tests_passed += 1
                print(f"✅ Passed - Status: {response.status_code}")
                try:
                    response_data = response.json()
                    if isinstance(response_data, dict) and len(str(response_data)) < 500:
                        print(f"   Response: {response_data}")
                    return True, response_data
                except:
                    return True, {}
            else:
                print(f"❌ Failed - Expected {expected_status}, got {response.status_code}")
                try:
                    error_data = response.json()
                    print(f"   Error: {error_data}")
                except:
                    print(f"   Error: {response.text}")
                return False, {}

        except requests.exceptions.RequestException as e:
            print(f"❌ Failed - Network Error: {str(e)}")
            return False, {}
        except Exception as e:
            print(f"❌ Failed - Error: {str(e)}")
            return False, {}

    def test_health_check(self):
        """Test health endpoint"""
        return self.run_test("Health Check", "GET", "api/health", 200)

    def test_admin_login(self):
        """Test admin login"""
        success, response = self.run_test(
            "Admin Login",
            "POST",
            "api/auth/login",
            200,
            data={"email": "admin@parkeasy.com", "password": "admin123"}
        )
        if success and 'token' in response:
            self.token = response['token']
            self.user_data = response.get('user', {})
            print(f"   Logged in as: {self.user_data.get('name')} ({self.user_data.get('role')})")
            return True
        return False

    def test_get_all_slots(self):
        """Test getting all parking slots"""
        success, response = self.run_test("Get All Slots", "GET", "api/slots", 200)
        if success and 'slots' in response:
            slots = response['slots']
            print(f"   Found {len(slots)} parking slots")
            
            # Check slot structure
            if slots:
                sample_slot = slots[0]
                required_fields = ['id', 'slot_number', 'level', 'status', 'location', 'hourly_rate']
                missing_fields = [field for field in required_fields if field not in sample_slot]
                if missing_fields:
                    print(f"   ⚠️  Missing fields in slot data: {missing_fields}")
                else:
                    print(f"   ✅ Slot structure is correct")
                
                # Check levels
                levels = set(slot['level'] for slot in slots)
                expected_levels = {'Ground Floor', 'First Floor', 'Second Floor'}
                if levels == expected_levels:
                    print(f"   ✅ All 3 levels present: {levels}")
                else:
                    print(f"   ⚠️  Expected levels {expected_levels}, got {levels}")
            
            return True
        return False

    def test_get_available_slots(self):
        """Test getting available slots only"""
        success, response = self.run_test("Get Available Slots", "GET", "api/slots/available", 200)
        if success and 'slots' in response:
            available_slots = response['slots']
            print(f"   Found {len(available_slots)} available slots")
            return True
        return False

    def test_admin_dashboard(self):
        """Test admin dashboard endpoint"""
        success, response = self.run_test("Admin Dashboard", "GET", "api/admin/dashboard", 200)
        if success and 'stats' in response:
            stats = response['stats']
            required_stats = ['total_slots', 'occupied_slots', 'available_slots', 'total_bookings', 'active_bookings', 'total_revenue']
            missing_stats = [stat for stat in required_stats if stat not in stats]
            if missing_stats:
                print(f"   ⚠️  Missing stats: {missing_stats}")
            else:
                print(f"   ✅ All required stats present")
                print(f"   Stats: Total Slots: {stats['total_slots']}, Available: {stats['available_slots']}, Revenue: ₹{stats['total_revenue']}")
            return True
        return False

    def test_admin_users(self):
        """Test getting all users (admin only)"""
        success, response = self.run_test("Get All Users", "GET", "api/admin/users", 200)
        if success and 'users' in response:
            users = response['users']
            print(f"   Found {len(users)} users")
            admin_users = [u for u in users if u.get('role') == 'admin']
            print(f"   Admin users: {len(admin_users)}")
            return True
        return False

    def test_user_bookings(self):
        """Test getting user's bookings"""
        success, response = self.run_test("Get My Bookings", "GET", "api/bookings/my", 200)
        if success and 'bookings' in response:
            bookings = response['bookings']
            print(f"   Found {len(bookings)} bookings for current user")
            return True
        return False

    def test_create_booking_order(self):
        """Test creating a booking order (without payment)"""
        # First get an available slot
        success, response = self.run_test("Get Available Slots for Booking", "GET", "api/slots/available", 200)
        if not success or not response.get('slots'):
            print("   ⚠️  No available slots to test booking")
            return False
        
        available_slot = response['slots'][0]
        slot_id = available_slot['id']
        hourly_rate = available_slot['hourly_rate']
        
        booking_data = {
            "slot_id": slot_id,
            "hours": 2,
            "amount": hourly_rate * 2 * 100  # Convert to paise
        }
        
        success, response = self.run_test(
            "Create Booking Order",
            "POST",
            "api/bookings/create-order",
            200,
            data=booking_data
        )
        
        if success:
            required_fields = ['booking_id', 'order_id', 'amount', 'currency']
            missing_fields = [field for field in required_fields if field not in response]
            if missing_fields:
                print(f"   ⚠️  Missing fields in booking response: {missing_fields}")
            else:
                print(f"   ✅ Booking order created successfully")
                print(f"   Order ID: {response.get('order_id')}")
            return True
        return False

    def test_unauthorized_access(self):
        """Test accessing admin endpoints without proper role"""
        # Temporarily remove token
        original_token = self.token
        self.token = None
        
        success, _ = self.run_test("Unauthorized Admin Access", "GET", "api/admin/dashboard", 401)
        
        # Restore token
        self.token = original_token
        return success

def main():
    print("🚀 Starting ParkEase API Testing...")
    print("=" * 50)
    
    tester = ParkEaseAPITester()
    
    # Run all tests
    tests = [
        tester.test_health_check,
        tester.test_admin_login,
        tester.test_get_all_slots,
        tester.test_get_available_slots,
        tester.test_admin_dashboard,
        tester.test_admin_users,
        tester.test_user_bookings,
        tester.test_create_booking_order,
        tester.test_unauthorized_access,
    ]
    
    for test in tests:
        try:
            test()
        except Exception as e:
            print(f"❌ Test failed with exception: {str(e)}")
    
    # Print final results
    print("\n" + "=" * 50)
    print(f"📊 FINAL RESULTS:")
    print(f"   Tests Run: {tester.tests_run}")
    print(f"   Tests Passed: {tester.tests_passed}")
    print(f"   Success Rate: {(tester.tests_passed/tester.tests_run*100):.1f}%")
    
    if tester.tests_passed == tester.tests_run:
        print("🎉 All tests passed! Backend APIs are working correctly.")
        return 0
    else:
        print("⚠️  Some tests failed. Check the issues above.")
        return 1

if __name__ == "__main__":
    sys.exit(main())