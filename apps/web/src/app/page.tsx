import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">JustFishd</h1>
      <p className="mt-4 text-lg text-gray-700">
        Fresh whole fish, straight from the boat to your pickup point.
      </p>
      <Link
        href="/listings"
        className="mt-8 inline-block rounded-md bg-blue-700 px-5 py-3 font-medium text-white hover:bg-blue-800"
      >
        Browse today&apos;s catch
      </Link>
    </main>
  );
}
