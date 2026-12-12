import { AuthForm } from '../auth-form';
import { desktopRequestId } from '../auth-messages';
import { availableProviders } from '../providers';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Create account · Midnyte Account' };

export default async function SignupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { desktop } = await searchParams;
  return <AuthForm mode="signup" desktop={desktopRequestId(desktop)} providers={availableProviders()} />;
}
