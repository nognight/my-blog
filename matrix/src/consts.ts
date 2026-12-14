// Place any global data in this file.
// You can import this data from anywhere in your site by using the `import` keyword.

export const SITE_TITLE = 'Matrix';
export const SITE_DESCRIPTION = 'Welcome to my website!';

// Bare values like Vercel's [SENSITIVE] placeholder resolve against the current page.
const chatEndpoint = import.meta.env.PUBLIC_CHAT_ENDPOINT?.trim() ?? '';
export const CHAT_ENDPOINT =
	chatEndpoint.startsWith('/') || (/^https?:\/\//i.test(chatEndpoint) && URL.canParse(chatEndpoint))
		? chatEndpoint
		: 'https://ai-chat.nognight.workers.dev/chat';
export const CHAT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
export const CHAT_MAX_TOKENS = 16384;
export const CHAT_TEMPERATURE = 1;
export const CHAT_TOP_P = 0.95;
