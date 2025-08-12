import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Badge } from './components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from './components/ui/dialog';
import { Alert, AlertDescription } from './components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select';
import { toast, Toaster } from './components/ui/use-toast';
import { 
  Car, 
  User, 
  Settings, 
  LogOut, 
  CreditCard, 
  MapPin, 
  Clock, 
  IndianRupee,
  Users,
  BarChart3,
  Shield,
  RefreshCw
} from 'lucide-react';
import './App.css';

const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || 'http://localhost:8001';

function App() {
  const [user, setUser] = useState(null);
  const [currentPage, setCurrentPage] = useState('parking');
  const [slots, setSlots] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [adminStats, setAdminStats] = useState(null);
  const [allUsers, setAllUsers] = useState([]);

  // Authentication state
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [authForm, setAuthForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: ''
  });

  // Booking state
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [bookingHours, setBookingHours] = useState(1);

  useEffect(() => {
    const token = localStorage.getItem('token');
    const userData = localStorage.getItem('user');
    if (token && userData) {
      setUser(JSON.parse(userData));
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchSlots();
      fetchUserBookings();
      if (user.role === 'admin') {
        fetchAdminData();
      }
    }
  }, [user]);

  const fetchSlots = async () => {
    try {
      const response = await axios.get(`${API_BASE_URL}/api/slots`);
      setSlots(response.data.slots);
    } catch (error) {
      console.error('Error fetching slots:', error);
    }
  };

  const fetchUserBookings = async () => {
    try {
      const response = await axios.get(`${API_BASE_URL}/api/bookings/my`);
      setBookings(response.data.bookings);
    } catch (error) {
      console.error('Error fetching bookings:', error);
    }
  };

  const fetchAdminData = async () => {
    try {
      const [statsResponse, usersResponse] = await Promise.all([
        axios.get(`${API_BASE_URL}/api/admin/dashboard`),
        axios.get(`${API_BASE_URL}/api/admin/users`)
      ]);
      setAdminStats(statsResponse.data.stats);
      setAllUsers(usersResponse.data.users);
    } catch (error) {
      console.error('Error fetching admin data:', error);
    }
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    try {
      const endpoint = isLoginMode ? '/api/auth/login' : '/api/auth/register';
      const payload = isLoginMode 
        ? { email: authForm.email, password: authForm.password }
        : authForm;
      
      const response = await axios.post(`${API_BASE_URL}${endpoint}`, payload);
      
      localStorage.setItem('token', response.data.token);
      localStorage.setItem('user', JSON.stringify(response.data.user));
      axios.defaults.headers.common['Authorization'] = `Bearer ${response.data.token}`;
      
      setUser(response.data.user);
      toast({
        title: "Success!",
        description: response.data.message,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: error.response?.data?.detail || "Authentication failed",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    delete axios.defaults.headers.common['Authorization'];
    setUser(null);
    setCurrentPage('parking');
  };

  const handleSlotClick = (slot) => {
    if (slot.status === 'available') {
      setSelectedSlot(slot);
    }
  };

  const handleBookSlot = async () => {
    if (!selectedSlot) return;
    
    setLoading(true);
    const amount = selectedSlot.hourly_rate * bookingHours * 100; // Convert to paise
    
    try {
      const response = await axios.post(`${API_BASE_URL}/api/bookings/create-order`, {
        slot_id: selectedSlot.id,
        hours: bookingHours,
        amount: amount
      });

      // Initialize Razorpay payment
      const options = {
        key: "rzp_test_1DP5mmOlF5G5ag", // Test key
        amount: response.data.amount,
        currency: "INR",
        name: "ParkEase",
        description: `Parking slot ${selectedSlot.slot_number}`,
        order_id: response.data.order_id,
        handler: async function (paymentResponse) {
          try {
            await axios.post(`${API_BASE_URL}/api/bookings/confirm`, {
              razorpay_payment_id: paymentResponse.razorpay_payment_id,
              razorpay_order_id: paymentResponse.razorpay_order_id,
              razorpay_signature: paymentResponse.razorpay_signature
            });
            
            toast({
              title: "Booking Confirmed!",
              description: "Your parking slot has been booked successfully.",
            });
            
            fetchSlots();
            fetchUserBookings();
            setSelectedSlot(null);
          } catch (error) {
            toast({
              title: "Error",
              description: "Payment successful but booking confirmation failed",
              variant: "destructive",
            });
          }
        },
        prefill: {
          name: user.name,
          email: user.email,
          contact: user.phone
        },
        theme: {
          color: "#3B82F6"
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (error) {
      toast({
        title: "Error",
        description: error.response?.data?.detail || "Failed to create booking",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const updateSlotStatus = async (slotId, status) => {
    try {
      await axios.put(`${API_BASE_URL}/api/slots/${slotId}`, { status });
      fetchSlots();
      toast({
        title: "Success",
        description: "Slot status updated successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update slot status",
        variant: "destructive",
      });
    }
  };

  const updateUserRole = async (userId, newRole) => {
    try {
      await axios.put(`${API_BASE_URL}/api/admin/users/role`, {
        user_id: userId,
        new_role: newRole
      });
      fetchAdminData();
      toast({
        title: "Success",
        description: "User role updated successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update user role",
        variant: "destructive",
      });
    }
  };

  const getSlotStatusColor = (status) => {
    switch (status) {
      case 'available':
        return 'bg-green-500 hover:bg-green-600 text-white';
      case 'occupied':
        return 'bg-red-500 text-white cursor-not-allowed';
      case 'maintenance':
        return 'bg-yellow-500 text-white cursor-not-allowed';
      default:
        return 'bg-gray-500 text-white';
    }
  };

  const groupSlotsByLevel = (slots) => {
    return slots.reduce((acc, slot) => {
      if (!acc[slot.level]) {
        acc[slot.level] = [];
      }
      acc[slot.level].push(slot);
      return acc;
    }, {});
  };

  // Login/Register Page
  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="flex items-center justify-center mb-4">
              <Car className="h-10 w-10 text-blue-600 mr-2" />
              <h1 className="text-3xl font-bold text-gray-800">ParkEase</h1>
            </div>
            <CardTitle>{isLoginMode ? 'Welcome Back' : 'Create Account'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAuth} className="space-y-4">
              {!isLoginMode && (
                <>
                  <Input
                    placeholder="Full Name"
                    value={authForm.name}
                    onChange={(e) => setAuthForm({...authForm, name: e.target.value})}
                    required
                  />
                  <Input
                    placeholder="Phone Number"
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({...authForm, phone: e.target.value})}
                    required
                  />
                </>
              )}
              <Input
                type="email"
                placeholder="Email"
                value={authForm.email}
                onChange={(e) => setAuthForm({...authForm, email: e.target.value})}
                required
              />
              <Input
                type="password"
                placeholder="Password"
                value={authForm.password}
                onChange={(e) => setAuthForm({...authForm, password: e.target.value})}
                required
              />
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Please wait...' : (isLoginMode ? 'Login' : 'Register')}
              </Button>
            </form>
            <div className="mt-4 text-center">
              <button
                type="button"
                className="text-blue-600 hover:underline"
                onClick={() => setIsLoginMode(!isLoginMode)}
              >
                {isLoginMode ? 'Need an account? Register' : 'Have an account? Login'}
              </button>
            </div>
            {isLoginMode && (
              <div className="mt-4 p-3 bg-gray-50 rounded-lg text-sm">
                <p className="font-semibold">Demo Credentials:</p>
                <p>Admin: admin@parkeasy.com / admin123</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const groupedSlots = groupSlotsByLevel(slots);

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center">
              <Car className="h-8 w-8 text-blue-600 mr-2" />
              <h1 className="text-2xl font-bold text-gray-800">ParkEase</h1>
            </div>
            <div className="flex items-center space-x-4">
              <Badge variant="secondary" className="capitalize">
                {user.role}
              </Badge>
              <span className="text-gray-700">{user.name}</span>
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Navigation */}
      <nav className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex space-x-8">
            <button
              onClick={() => setCurrentPage('parking')}
              className={`py-4 px-1 border-b-2 font-medium text-sm ${
                currentPage === 'parking'
                  ? 'border-blue-500 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <MapPin className="h-4 w-4 inline mr-2" />
              Parking Slots
            </button>
            <button
              onClick={() => setCurrentPage('bookings')}
              className={`py-4 px-1 border-b-2 font-medium text-sm ${
                currentPage === 'bookings'
                  ? 'border-blue-500 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <Clock className="h-4 w-4 inline mr-2" />
              My Bookings
            </button>
            {(user.role === 'admin' || user.role === 'staff') && (
              <button
                onClick={() => setCurrentPage('management')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  currentPage === 'management'
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <Settings className="h-4 w-4 inline mr-2" />
                Management
              </button>
            )}
            {user.role === 'admin' && (
              <button
                onClick={() => setCurrentPage('admin')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  currentPage === 'admin'
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <Shield className="h-4 w-4 inline mr-2" />
                Admin Dashboard
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8">
        {currentPage === 'parking' && (
          <div>
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold text-gray-900">Parking Slots</h2>
              <Button onClick={fetchSlots} variant="outline" size="sm">
                <RefreshCw className="h-4 w-4 mr-2" />
                Refresh
              </Button>
            </div>

            {/* Legend */}
            <div className="flex space-x-4 mb-6">
              <div className="flex items-center">
                <div className="w-4 h-4 bg-green-500 rounded mr-2"></div>
                <span className="text-sm">Available</span>
              </div>
              <div className="flex items-center">
                <div className="w-4 h-4 bg-red-500 rounded mr-2"></div>
                <span className="text-sm">Occupied</span>
              </div>
              <div className="flex items-center">
                <div className="w-4 h-4 bg-yellow-500 rounded mr-2"></div>
                <span className="text-sm">Maintenance</span>
              </div>
            </div>

            {/* Parking Slots by Level */}
            {Object.entries(groupedSlots).map(([level, levelSlots]) => (
              <Card key={level} className="mb-6">
                <CardHeader>
                  <CardTitle>{level}</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-5 md:grid-cols-10 gap-3">
                    {levelSlots.map((slot) => (
                      <button
                        key={slot.id}
                        onClick={() => handleSlotClick(slot)}
                        className={`
                          p-4 rounded-lg text-sm font-medium transition-colors
                          ${getSlotStatusColor(slot.status)}
                        `}
                        disabled={slot.status !== 'available'}
                      >
                        {slot.slot_number}
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}

            {/* Booking Dialog */}
            <Dialog open={!!selectedSlot} onOpenChange={() => setSelectedSlot(null)}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Book Parking Slot {selectedSlot?.slot_number}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <p><strong>Location:</strong> {selectedSlot?.location}</p>
                    <p><strong>Rate:</strong> ₹{selectedSlot?.hourly_rate}/hour</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Duration (hours):</label>
                    <Select value={bookingHours.toString()} onValueChange={(value) => setBookingHours(parseInt(value))}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[1, 2, 3, 4, 5, 6, 8, 12, 24].map((hours) => (
                          <SelectItem key={hours} value={hours.toString()}>
                            {hours} hour{hours > 1 ? 's' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg">
                    <p><strong>Total Amount:</strong> ₹{(selectedSlot?.hourly_rate || 0) * bookingHours}</p>
                  </div>
                  <Button onClick={handleBookSlot} className="w-full" disabled={loading}>
                    <CreditCard className="h-4 w-4 mr-2" />
                    {loading ? 'Processing...' : 'Pay Now'}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        )}

        {currentPage === 'bookings' && (
          <div>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">My Bookings</h2>
            <div className="grid gap-4">
              {bookings.map((booking) => (
                <Card key={booking.id}>
                  <CardContent className="p-6">
                    <div className="flex justify-between items-start">
                      <div>
                        <h3 className="font-semibold text-lg">
                          Slot {booking.slot_details?.slot_number}
                        </h3>
                        <p className="text-gray-600">{booking.slot_details?.location}</p>
                        <p className="text-sm text-gray-500 mt-1">
                          {new Date(booking.booking_time).toLocaleString()} - 
                          {new Date(booking.end_time).toLocaleString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <Badge 
                          variant={booking.payment_status === 'completed' ? 'default' : 'secondary'}
                        >
                          {booking.payment_status}
                        </Badge>
                        <p className="text-lg font-semibold mt-2">
                          ₹{booking.amount / 100}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
              {bookings.length === 0 && (
                <Card>
                  <CardContent className="p-6 text-center">
                    <p className="text-gray-500">No bookings found</p>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}

        {currentPage === 'management' && (user.role === 'admin' || user.role === 'staff') && (
          <div>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Slot Management</h2>
            <div className="grid gap-4">
              {slots.map((slot) => (
                <Card key={slot.id}>
                  <CardContent className="p-4">
                    <div className="flex justify-between items-center">
                      <div>
                        <h3 className="font-semibold">{slot.slot_number}</h3>
                        <p className="text-gray-600">{slot.location}</p>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Badge variant={slot.status === 'available' ? 'default' : 'destructive'}>
                          {slot.status}
                        </Badge>
                        <Select 
                          value={slot.status} 
                          onValueChange={(value) => updateSlotStatus(slot.id, value)}
                        >
                          <SelectTrigger className="w-32">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="available">Available</SelectItem>
                            <SelectItem value="occupied">Occupied</SelectItem>
                            <SelectItem value="maintenance">Maintenance</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {currentPage === 'admin' && user.role === 'admin' && adminStats && (
          <div>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Admin Dashboard</h2>
            
            {/* Stats Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              <Card>
                <CardContent className="p-6">
                  <div className="flex items-center">
                    <MapPin className="h-8 w-8 text-blue-600 mr-3" />
                    <div>
                      <p className="text-sm font-medium text-gray-600">Total Slots</p>
                      <p className="text-2xl font-bold">{adminStats.total_slots}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              
              <Card>
                <CardContent className="p-6">
                  <div className="flex items-center">
                    <Car className="h-8 w-8 text-red-600 mr-3" />
                    <div>
                      <p className="text-sm font-medium text-gray-600">Occupied</p>
                      <p className="text-2xl font-bold">{adminStats.occupied_slots}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              
              <Card>
                <CardContent className="p-6">
                  <div className="flex items-center">
                    <BarChart3 className="h-8 w-8 text-green-600 mr-3" />
                    <div>
                      <p className="text-sm font-medium text-gray-600">Total Bookings</p>
                      <p className="text-2xl font-bold">{adminStats.total_bookings}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              
              <Card>
                <CardContent className="p-6">
                  <div className="flex items-center">
                    <IndianRupee className="h-8 w-8 text-yellow-600 mr-3" />
                    <div>
                      <p className="text-sm font-medium text-gray-600">Revenue</p>
                      <p className="text-2xl font-bold">₹{adminStats.total_revenue}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* User Management */}
            <Card>
              <CardHeader>
                <CardTitle>User Management</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {allUsers.map((userData) => (
                    <div key={userData.id} className="flex justify-between items-center p-4 border rounded-lg">
                      <div>
                        <h3 className="font-semibold">{userData.name}</h3>
                        <p className="text-gray-600">{userData.email}</p>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Badge variant="outline" className="capitalize">
                          {userData.role}
                        </Badge>
                        {userData.id !== user.id && (
                          <Select
                            value={userData.role}
                            onValueChange={(value) => updateUserRole(userData.id, value)}
                          >
                            <SelectTrigger className="w-24">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="user">User</SelectItem>
                              <SelectItem value="staff">Staff</SelectItem>
                              <SelectItem value="admin">Admin</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </main>
      <Toaster />
    </div>
  );
}

export default App;