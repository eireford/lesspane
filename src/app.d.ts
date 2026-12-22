// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	/** The release version from package.json, replaced at build time (vite.config.ts). */
	const __APP_VERSION__: string;

	namespace App {
		// interface Error {}
		interface Locals {
			/** Who is using /admin or /crew: the signed-in owner's, crew member's or agent's email (none with the password). */
			admin?: string | null;
			/** What they may do there (#lib/server/admin-access.ts): an owner anything, an agent read and test, crew /crew only. */
			adminKind?: 'owner' | 'agent' | 'crew';
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
