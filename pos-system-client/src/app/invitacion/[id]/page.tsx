import { InvitationView } from './invitation-view';

export default async function InvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvitationView id={id} />;
}
