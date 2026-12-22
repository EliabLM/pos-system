import { StateCreator } from 'zustand';
import { AppState, AuthSlice } from '../types';
import { SessionUser } from '@/interfaces';

export const createAuthSlice: StateCreator<AppState, [], [], AuthSlice> =
    (set) => ({
        user: null,
        setUser: (user: SessionUser | null) => set({ user })
    });