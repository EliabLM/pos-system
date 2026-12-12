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
  },
};

export type Colors = (typeof palettes)['light'];

export const useColors = (): Colors => palettes[useColorScheme() === 'dark' ? 'dark' : 'light'];

export const radius = { card: 10, control: 8 };
