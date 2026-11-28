import { Navigate, Route, Routes } from 'react-router-dom'

import { FullPageMessage } from './components/FullPageMessage'
import { RequireRole } from './components/RequireRole'
import { useAuth } from './hooks/useAuth'
import { AdminHome } from './pages/admin/AdminHome'
import { AdminWelcome } from './pages/admin/AdminWelcome'
import { ImportWizardPage } from './pages/admin/import/ImportWizardPage'
import { AuctioneerStage } from './pages/auctioneer/AuctioneerStage'
import { BidderHome } from './pages/bidder/BidderHome'
import { ChooseRolePage } from './pages/ChooseRolePage'
import { LoginPage } from './pages/LoginPage'
import { SpectatorDisplay } from './pages/spectator/SpectatorDisplay'
import { homePathFor } from './roles'

function HomeRedirect() {
  const { user, loading } = useAuth()
  if (loading) return <FullPageMessage>Loading…</FullPageMessage>
  return <Navigate to={user ? homePathFor(user.roles) : '/login'} replace />
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/choose" element={<RequireRole><ChooseRolePage /></RequireRole>} />
      <Route path="/admin" element={<RequireRole role="admin"><AdminHome /></RequireRole>}>
        <Route index element={<AdminWelcome />} />
        <Route path="import" element={<ImportWizardPage />} />
      </Route>
      <Route path="/auctioneer" element={<RequireRole role="auctioneer"><AuctioneerStage /></RequireRole>} />
      <Route path="/bidder" element={<RequireRole role="bidder"><BidderHome /></RequireRole>} />
      <Route path="/spectator" element={<RequireRole role="spectator"><SpectatorDisplay /></RequireRole>} />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  )
}
