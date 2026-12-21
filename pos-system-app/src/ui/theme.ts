import { useColorScheme } from 'react-native';

const palettes = {
  light: {
    page: '#f4f4f5',
    card: '#ffffff',
    border: '#e4e4e7',
    text: '#09090b',
    textMuted: '#71717b',
    primary: '#00c950',
    primaryText: '#f0fdf4',
    destructive: '#e7000b',
    destructiveText: '#ffffff',
    warning: '#fef3c7',
    warningText: '#92400e',
    down: '#c10007',
    destructiveWash: '#fef2f2',
    destructiveSoft: '#fee2e2',
    gold: '#fef3c7',
    goldText: '#92400e',
    blue: '#2563eb',
    purple: '#9333ea',
    amber: '#d97706',
    success: '#dcfce7',
    successText: '#15803d',
    track: '#f4f4f5',
    accentSoft: '#f0fdf4',
    series: { blue: '#2563eb', green: '#00a63e', orange: '#d97706', purple: '#9333ea', pink: '#db2777', gray: '#71717b', red: '#c10007', ink: '#09090b' },
  },
  dark: {
    page: '#09090b',
    card: '#18181b',
    border: '#27272a',
    text: '#fafafa',
    textMuted: '#9f9fa9',
    primary: '#00bc7d',
    primaryText: '#0d542b',
    destructive: '#ff6467',
    destructiveText: '#ffffff',
    warning: '#78350f',
    warningText: '#fde68a',
    down: '#ff6467',
    destructiveWash: '#2a1214',
    destructiveSoft: '#4a1d1f',
    gold: '#78350f',
    goldText: '#fde68a',
    blue: '#60a5fa',
    purple: '#c084fc',
    amber: '#fbbf24',
    success: '#052e16',
    successText: '#4ade80',
    track: '#27272a',
    accentSoft: '#052e16',
    series: { blue: '#60a5fa', green: '#00bc7d', orange: '#fbbf24', purple: '#c084fc', pink: '#f472b6', gray: '#9f9fa9', red: '#ff6467', ink: '#fafafa' },
  },
};

export type Colors = (typeof palettes)['light'];
export type SeriesColor = keyof Colors['series'];

export const useColors = (): Colors => palettes[useColorScheme() === 'dark' ? 'dark' : 'light'];

export const radius = { card: 10, control: 8 };
