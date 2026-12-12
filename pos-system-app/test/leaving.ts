import { jest } from '@jest/globals';
import { act } from '@testing-library/react-native';
import { Alert } from 'react-native';

export function watchLeaveWarning() {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  alert.mockClear();
  return {
    times: () => alert.mock.calls.length,
    choose: (option: 'Quedarme' | 'Salir') =>
      act(async () => alert.mock.calls.at(-1)?.[2]?.find(({ text }) => text === option)?.onPress?.()),
  };
}
