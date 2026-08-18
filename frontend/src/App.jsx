import { useState, useEffect, lazy, Suspense } from 'react'
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { ToastContainer } from 'react-toastify'
import 'react-toastify/dist/ReactToastify.css'
import { useGetProfileQuery, useLogoutMutation } from './store/slices/authApiSlice'

// Auth/landing pages load eagerly since they're the very first thing shown.
import AuthPage from './pages/AuthPage'
import LandingPage from './pages/LandingPage'
import AboutPage from './pages/AboutPage'

// Everything past login is route-based code-split, so the initial bundle
// only ships what's needed for the landing/login screen. Each page becomes
// its own chunk, fetched on demand when the user actually navigates there.
const DashboardLayout    = lazy(() => import('./pages/DashboardLayout'))
const DashboardHome      = lazy(() => import('./pages/dashboard/DashboardHome'))
const ProductManagement  = lazy(() => import('./pages/dashboard/ProductManagement'))
const ProductCategories  = lazy(() => import('./pages/dashboard/ProductCategories'))
const OrderReturns       = lazy(() => import('./pages/dashboard/OrderReturns'))
const LossManagement     = lazy(() => import('./pages/dashboard/LossManagement'))
const POS                = lazy(() => import('./pages/dashboard/POS'))
const OrderManagement    = lazy(() => import('./pages/dashboard/OrderManagement'))
const ShopsManagement    = lazy(() => import('./pages/dashboard/ShopsManagement'))
const ShopInvoices       = lazy(() => import('./pages/dashboard/ShopInvoices'))
const SalesmanManagement = lazy(() => import('./pages/dashboard/SalesmanManagement'))
const SalesmanProfile    = lazy(() => import('./pages/dashboard/SalesmanProfile'))
const UdharManagement    = lazy(() => import('./pages/dashboard/UdharManagement'))
const Reports            = lazy(() => import('./pages/dashboard/Reports'))
const Settings           = lazy(() => import('./pages/dashboard/Settings'))
const InvoiceSystem      = lazy(() => import('./pages/dashboard/InvoiceSystem'))
const ExpenseManagement  = lazy(() => import('./pages/dashboard/ExpenseManagement'))
const SupplierManagement = lazy(() => import('./pages/dashboard/SupplierManagement'))

const SAPayments         = lazy(() => import('./pages/super-admin/SAPayments'))
const SALayout           = lazy(() => import('./pages/super-admin/SALayout'))
const SADashboard        = lazy(() => import('./pages/super-admin/SADashboard'))
const SAUserManagement   = lazy(() => import('./pages/super-admin/SAUserManagement'))
const SARestrictAccess   = lazy(() => import('./pages/super-admin/SARestrictAccess'))
const SASettings         = lazy(() => import('./pages/super-admin/SASettings'))

const SalesmanLayout     = lazy(() => import('./pages/salesman/SalesmanLayout'))
const SalesmanDashboard  = lazy(() => import('./pages/salesman/SalesmanDashboard'))
const SalesmanOrder      = lazy(() => import('./pages/salesman/SalesmanOrder'))
const SalesmanHistory    = lazy(() => import('./pages/salesman/SalesmanHistory'))
const SalesmanUdhar      = lazy(() => import('./pages/salesman/SalesmanUdhar'))

function RouteLoader() {
  return (
    <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f1f5f9' }}>
      <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '32px', color: '#16a34a' }} />
    </div>
  )
}

export default function App() {
  const token = localStorage.getItem('wholesale_token')
  const [user, setUser] = useState(null)
  
  const [logoutApi] = useLogoutMutation()
  
  // Auto-sync profile if token exists
  const { data: profileData, isLoading, isError } = useGetProfileQuery(undefined, {
    skip: !token
  })

  useEffect(() => {
    if (profileData) {
      setUser(prev => {
        const prevId = prev?._id || prev?.id
        const newId = profileData._id || profileData.id
        return prevId === newId ? prev : profileData
      })
    }
    if (isError) {
      handleLogout()
    }
  }, [profileData, isError])

  const handleLogin = (userData) => {
    setUser(userData)
  }

  const handleLogout = async () => {
    try {
      await logoutApi().unwrap()
    } catch (err) {
      console.error('Logout failed:', err)
    } finally {
      localStorage.removeItem('wholesale_token')
      setUser(null)
    }
  }

  if (token && isLoading) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f1f5f9' }}>
        <div style={{ textAlign: 'center' }}>
          <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '40px', color: '#3366ff', marginBottom: '16px' }} />
          <p style={{ fontFamily: 'Plus Jakarta Sans', fontWeight: 600, color: '#64748b' }}>Aapka account load ho raha hai...</p>
        </div>
      </div>
    )
  }

  return (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ToastContainer position="top-right" autoClose={3000} hideProgressBar={false} newestOnTop closeOnClick pauseOnHover theme="light" />
      <Suspense fallback={<RouteLoader />}>
      <Routes>
        {!user ? (
          <>
            <Route path="/" element={<LandingPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/login" element={<AuthPage onLogin={handleLogin} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        ) : user.status === 'Locked' ? (
          <Route path="*" element={
            <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: '20px', textAlign: 'center' }}>
              <div style={{ width: '80px', height: '80px', background: '#fee2e2', color: '#ef4444', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '32px', marginBottom: '20px' }}>
                <i className="fa-solid fa-lock" />
              </div>
              <h1 style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: '24px', fontWeight: 900, color: '#1e293b', marginBottom: '10px' }}>Account Suspended</h1>
              <p style={{ color: '#64748b', maxWidth: '400px', lineHeight: '1.6', marginBottom: '24px' }}>
                Aapka account block kar diya gaya hai. Admin se rabta karein.
              </p>
              <button onClick={handleLogout} style={{ padding: '10px 24px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#fff', fontWeight: 600, cursor: 'pointer' }}>
                Return to Login
              </button>
            </div>
          } />
        ) : (
          <>
            {user.role === 'super-admin' ? (
              <Route path="/super-admin" element={<SALayout user={user} onLogout={handleLogout} />}>
                <Route index element={<SADashboard />} />
                <Route path="users"    element={<SAUserManagement />} />
                <Route path="restrict-access" element={<SARestrictAccess />} />
                <Route path="payments" element={<SAPayments />} />
                <Route path="settings" element={<SASettings />} />
                <Route path="*"        element={<Navigate to="/super-admin" replace />} />
              </Route>
            ) : user.role === 'salesman' ? (
              <Route path="/salesman" element={<SalesmanLayout user={user} onLogout={handleLogout} />}>
                <Route index          element={<SalesmanDashboard />} />
                <Route path="order"   element={<SalesmanOrder />} />
                <Route path="history" element={<SalesmanHistory />} />
                <Route path="udhar"   element={<SalesmanUdhar />} />
                <Route path="*"       element={<Navigate to="/salesman" replace />} />
              </Route>
            ) : (
              <Route path="/" element={<DashboardLayout user={user} onLogout={handleLogout} />}>
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard"  element={<DashboardHome />} />
                <Route path="products"   element={<ProductManagement />} />
                <Route path="products/categories" element={<ProductCategories />} />
                <Route path="products/returns"    element={<OrderReturns />} />
                <Route path="products/loss"       element={<LossManagement />} />
                <Route path="pos"        element={<POS />} />
                <Route path="orders"     element={<OrderManagement />} />
                <Route path="shops"      element={<ShopsManagement />} />
                <Route path="shops/:id"  element={<ShopInvoices />} />
                <Route path="suppliers"  element={<SupplierManagement />} />
                <Route path="purchases"  element={<Navigate to="/suppliers" replace />} />
                <Route path="udhar"      element={<UdharManagement key="udhar-list" />} />
                <Route path="udhar/:shopId" element={<UdharManagement key="udhar-detail" />} />
                <Route path="salesman"   element={<SalesmanManagement />} />
                <Route path="salesman/:id" element={<SalesmanProfile />} />
                <Route path="invoices"         element={<InvoiceSystem />} />
                <Route path="expenses"         element={<ExpenseManagement />} />
                <Route path="reports"    element={<Reports />} />
                <Route path="settings"   element={<Settings />} />
                <Route path="*"          element={<Navigate to="/dashboard" replace />} />
              </Route>
            )}
            <Route path="*" element={<Navigate to={user.role === 'super-admin' ? '/super-admin' : user.role === 'salesman' ? '/salesman' : '/dashboard'} replace />} />
          </>
        )}
      </Routes>
      </Suspense>
    </HashRouter>
  )
}
