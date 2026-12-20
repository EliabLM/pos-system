import { RefreshControl } from 'react-native';

import { Screen } from '@/ui/screen';
import { AssistantConnections, useAssistantConnections } from './assistant-connections';

export function AssistantsScreen() {
  const { isFetching, refetch } = useAssistantConnections();
  return (
    <Screen refreshControl={<RefreshControl refreshing={isFetching} onRefresh={() => void refetch()} />}>
      <AssistantConnections />
    </Screen>
  );
}
