import type { LayoutServerLoad } from './$types';

// Owner-only (hooks.server.ts). Who is here, for the top line: the signed-in owner (null with the password), or an
// AI agent, which only reads.
export const load: LayoutServerLoad = ({ locals }) => ({ admin: locals.admin ?? null, agent: locals.adminKind === 'agent' });
