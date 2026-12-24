import NextAuth from "next-auth";
import { buildAuthOptions } from "@/lib/auth";

/** Providers byggs per anrop eftersom de styrs av adminkonfigurationen i databasen. */
async function handler(req: Request, ctx: RouteContext<"/api/auth/[...nextauth]">) {
  const options = await buildAuthOptions();
  return NextAuth(req as never, ctx as never, options);
}

export { handler as GET, handler as POST };
