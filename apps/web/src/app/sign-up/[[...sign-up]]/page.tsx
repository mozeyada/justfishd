import { SignUp } from '@clerk/nextjs';

export default function SignUpPage() {
  return (
    <main className="flex justify-center py-16">
      <SignUp />
    </main>
  );
}
