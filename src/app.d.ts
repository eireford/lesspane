// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	/** The release version from package.json, replaced at build time (vite.config.ts). */
	const __APP_VERSION__: string;

	namespace App {
		// interface Error {}
		interface Locals {
			/** Who is using /admin: the signed-in owner's or the agent's email (none with the password). */
			admin?: string | null;
			/** What they may do there (#lib/server/admin-access.ts): an owner anything, an agent read and test. */
			adminKind?: 'owner' | 'agent';
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
