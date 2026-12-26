'use client';

import { IconLoader2 } from '@tabler/icons-react';
import { useStore } from '@/store';
import ProfileScreen from './features/profile-screen';

export default function ProfilePage() {
  const user = useStore((state) => state.user);

  if (!user) {
    return (
      <div className="flex h-screen items-center justify-center">
        <IconLoader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return <ProfileScreen user={user} />;
}
