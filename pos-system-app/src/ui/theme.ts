import { useColorScheme } from 'react-native';

/** The colors of the web (pos-system-client/src/app/globals.css), converted from oklch. */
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
    // amber-100 / amber-800 of Tailwind, as the web marks low stock.
    warning: '#fef3c7',
    warningText: '#92400e',
    // red-700: a drop against yesterday, readable in small type.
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
    // amber-900 / amber-200 of Tailwind.
    warning: '#78350f',
    warningText: '#fde68a',
    down: '#ff6467',
  },
};

export type Colors = (typeof palettes)['light'];

export const useColors = (): Colors => palettes[useColorScheme() === 'dark' ? 'dark' : 'light'];

/** `--radius` of the web: 0.65rem for cards, 2px less for controls. */
export const radius = { card: 10, control: 8 };
