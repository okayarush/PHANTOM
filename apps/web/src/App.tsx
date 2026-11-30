import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "@/api/auth";
import { ApiError } from "@/api/client";
import { InspectorProvider } from "@/components/Inspector";
import { CopilotProvider, CopilotScreen } from "@/components/Copilot";
import { AppShell } from "@/shell/AppShell";
import { StoryPage } from "@/story/StoryPage";
import { SignInScreen } from "@/screens/SignIn";
import { OverviewScreen } from "@/screens/Overview";
import { IdentityMapScreen } from "@/screens/IdentityMapScreen";
import { CorrelationScreen } from "@/screens/CorrelationScreen";
import { DefenceScreen } from "@/screens/Defence";
import { ActivityScreen } from "@/screens/Activity";
import { ProfileScreen } from "@/screens/Profile";
import { OnboardingScreen } from "@/screens/Onboarding";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => {
        if (err instanceof ApiError && (err.isUnauthorized || err.isNotFound || err.isUnsupported)) return false;
        return count < 1;
      },
      refetchOnWindowFocus: false
    }
  }
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <InspectorProvider>
            <CopilotProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/" element={<StoryPage />} />
                  <Route path="/signin" element={<SignInScreen />} />
                  <Route path="/app" element={<AppShell />}>
                    <Route index element={<OverviewScreen />} />
                    <Route path="map" element={<IdentityMapScreen />} />
                    <Route path="correlation" element={<CorrelationScreen />} />
                    <Route path="intelligence/*" element={<IdentityMapScreen />} />
                    <Route path="defence/*" element={<DefenceScreen />} />
                    <Route path="timeline" element={<ActivityScreen />} />
                    <Route path="activity" element={<ActivityScreen />} />
                    <Route path="copilot" element={<CopilotScreen />} />
                    <Route path="profile" element={<ProfileScreen />} />
                    <Route path="onboarding" element={<OnboardingScreen />} />
                  </Route>
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </BrowserRouter>
            </CopilotProvider>
          </InspectorProvider>
        </AuthProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
export default App;
