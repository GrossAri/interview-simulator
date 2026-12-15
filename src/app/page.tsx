import SignInButton from "./SignInButton";

// Sign-in screen: the only page that works signed out (A1).
export default async function SignIn({ searchParams }: PageProps<"/">) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
      <h1 className="text-3xl font-semibold">AI Interview Simulator</h1>
      <p className="text-zinc-600">Practice a behavioral interview by voice and get a feedback report.</p>
      <SignInButton />
      {error && <p className="text-red-600">Sign-in failed. Please try again.</p>}
    </main>
  );
}
