import { Navigate, Route, Routes } from 'react-router-dom'

import { FullPageMessage } from './components/FullPageMessage'
import { RequireRole } from './components/RequireRole'
import { useAuth } from './hooks/useAuth'
import { AdminHome } from './pages/admin/AdminHome'
import { AdminWelcome } from './pages/admin/AdminWelcome'
import { BackgroundsPage } from './pages/admin/appearance/BackgroundsPage'
import { PlayersLobby, PlayersPage } from './pages/admin/players/PlayersPage'
import { AuctionSetupPage } from './pages/admin/auctions/AuctionSetupPage'
import { AuctionsPage } from './pages/admin/auctions/AuctionsPage'
import { ImportWizardPage } from './pages/admin/import/ImportWizardPage'
import { ResultsLobby, ResultsPage } from './pages/admin/results/ResultsPage'
import { AdminLiveLobby, AdminLivePage } from './pages/admin/live/AdminLivePage'
import { AuctioneerLobby, AuctioneerStage } from './pages/auctioneer/AuctioneerStage'
import { BidderHome, BidderLive } from './pages/bidder/BidderHome'
import { ChooseRolePage } from './pages/ChooseRolePage'
import { LiveDebugPage } from './pages/LiveDebugPage'
import { LoginPage } from './pages/LoginPage'
import { UsersPage } from './pages/admin/users/UsersPage'
import { SpectatorDisplay, SpectatorLobby } from './pages/spectator/SpectatorDisplay'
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
        <Route path="auctions" element={<AuctionsPage />} />
        <Route path="auctions/:auctionId" element={<AuctionSetupPage />} />
        <Route path="players" element={<PlayersLobby />} />
        <Route path="players/:auctionId" element={<PlayersPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="background" element={<BackgroundsPage />} />
        <Route path="live" element={<AdminLiveLobby />} />
        <Route path="live/:auctionId" element={<AdminLivePage />} />
        <Route path="results" element={<ResultsLobby />} />
        <Route path="results/:auctionId" element={<ResultsPage />} />
      </Route>
      <Route path="/auctioneer" element={<RequireRole role="auctioneer"><AuctioneerLobby /></RequireRole>} />
      <Route path="/auctioneer/:auctionId" element={<RequireRole role="auctioneer"><AuctioneerStage /></RequireRole>} />
      <Route path="/bidder" element={<RequireRole role="bidder"><BidderHome /></RequireRole>} />
      <Route path="/bidder/:auctionId" element={<RequireRole role="bidder"><BidderLive /></RequireRole>} />
      <Route path="/spectator" element={<RequireRole role="spectator"><SpectatorLobby /></RequireRole>} />
      <Route path="/spectator/:auctionId" element={<RequireRole role="spectator"><SpectatorDisplay /></RequireRole>} />
      <Route path="/live-debug" element={<RequireRole><LiveDebugPage /></RequireRole>} />
      <Route path="/live-debug/:auctionId" element={<RequireRole><LiveDebugPage /></RequireRole>} />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  )
}
