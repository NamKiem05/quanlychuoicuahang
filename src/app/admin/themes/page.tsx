import { connection } from "next/server";
import { Suspense } from "react";
import ThemeLibrary, { ThemeLibrarySkeleton } from "./theme-library";
import type { Query } from "./theme-admin-sections";

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  // The library reads the current time (date filters), so it must render per request.
  await connection();
  return <Suspense fallback={<main className="admin-content themes-page"><ThemeLibrarySkeleton /></main>}>
    <ThemeLibrary searchParams={searchParams} />
  </Suspense>;
}
