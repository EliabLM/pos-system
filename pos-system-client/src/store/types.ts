import { SessionUser, TempUser } from "@/interfaces";

export type LoginSlice = {
    stepIndex: number
    tempUser: TempUser | null
    setStepIndex: (stepIndex: number) => void
    setTempUser: (user: TempUser | null) => void
}

export type UiSlice = {
    theme: 'light' | 'dark';
    isSidebarOpen: boolean;
    toggleSidebar: () => void;
    setTheme: (t: 'light' | 'dark') => void;
};

export type AuthSlice = {
    user: SessionUser | null;
    setUser: (user: SessionUser | null) => void;
}

export type AppState = LoginSlice & AuthSlice
