<script lang="ts" module>
	/** The live address: canonical URLs and link previews always point here, so lesspane.net never competes. */
	export const SITE_URL = 'https://lesspane.com';
	export const DEFAULT_IMAGE = `${SITE_URL}/og.png`;
</script>

<script lang="ts">
	// Title, description, canonical URL and link-preview tags for one page, the same way on every page (hub plan:
	// hireeire docs/plans/seo.md). The preview image says LessPane is a demo (scripts/og-image.mjs).
	let {
		title,
		description,
		path,
		image = DEFAULT_IMAGE,
		type = 'website',
		noindex = false
	}: { title: string; description: string; path: string; image?: string; type?: 'website' | 'article' | 'video.other'; noindex?: boolean } =
		$props();

	const url = $derived(path === '/' ? SITE_URL : `${SITE_URL}${path}`);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={url} />
	{#if noindex}<meta name="robots" content="noindex" />{/if}
	<meta property="og:site_name" content="LessPane" />
	<meta property="og:type" content={type} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={url} />
	<meta property="og:image" content={image} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:locale" content="en_US" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={image} />
</svelte:head>
