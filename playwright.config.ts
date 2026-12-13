import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { env, MODELS, SERVER_DIR, USER_DAILY_BUDGET_USD } from './src/e2e/support/env.ts';

const CI = Boolean(process.env.CI);

/**
 * Configuration handed to each app server. The *_BASE_URL, E2E_SAFE_FETCH_ALLOW and
 * DISABLE_RATE_LIMITS vars exist only for this suite and are unset in production.
 */
interface AppOptions {
	port: number;
	baseUrl: string;
	ai: boolean;
	email: boolean;
	/** Headless-browser fallback for URL import behind bot challenges. */
	browser: boolean;
	/** The Gotenberg sidecar for PDF export (the fakes server stands in for it). */
	pdf?: boolean;
	/** Leave the app's rate limits on (they are off everywhere else). */
	rateLimits?: boolean;
}

function appEnv(opts: AppOptions) {
	return {
		NODE_ENV: 'production',
		PORT: String(opts.port),
		DATABASE_URL: env.databaseUrl,
		ORIGIN: opts.baseUrl,
		BETTER_AUTH_SECRET: 'e2e-better-auth-secret-not-for-production',
		COOKIE_SECURE: 'false',
		UPLOADS_DIR: path.join(SERVER_DIR, `uploads-${opts.port}`),
		DISABLE_RATE_LIMITS: opts.rateLimits ? '' : '1',
		// adapter-node's request body cap (default 512K): photos up to 25 MB plus multipart overhead.
		BODY_SIZE_LIMIT: '30M',

		// Empty strings, not absent keys: the app loads a .env file that must not fill these in with
		// real credentials.
		OPENROUTER_API_KEY: opts.ai ? 'e2e-openrouter-key' : '',
		GEMINI_API_KEY: opts.ai ? 'e2e-gemini-key' : '',
		OPENROUTER_BASE_URL: `${env.fakesUrl}/openrouter`,
		GEMINI_BASE_URL: `${env.fakesUrl}/gemini/`,
		AI_MODEL_BIG: MODELS.big,
		AI_MODEL_MEDIUM: MODELS.medium,
		AI_MODEL_SMALL: MODELS.small,
		AI_MODEL_IMAGE: MODELS.image,
		AI_MONTHLY_BUDGET_USD: '100000',
		AI_USER_DAILY_BUDGET_USD: String(USER_DAILY_BUDGET_USD),

		RESEND_API_KEY: opts.email ? 're_e2e_dummy_key' : '',
		RESEND_BASE_URL: `${env.fakesUrl}/resend`,
		EMAIL_FROM: opts.email ? 'Yumbry <no-reply@e2e.test>' : '',

		BROWSER_CDP_URL: opts.browser ? env.browserCdpUrl : '',
		BROWSER_PROXY_HOST: '127.0.0.1',

		GOTENBERG_URL: opts.pdf ? `${env.fakesUrl}/gotenberg` : '',

		E2E_SAFE_FETCH_ALLOW: `127.0.0.1:${env.fakesPort}`
	};
}

function appServer(opts: AppOptions) {
	return {
		command: env.serverCmd,
		cwd: SERVER_DIR,
		url: `${opts.baseUrl}${env.readyPath}`,
		env: appEnv(opts),
		reuseExistingServer: false,
		timeout: 60_000,
		stdout: 'pipe' as const,
		stderr: 'pipe' as const
	};
}

export default defineConfig({
	testDir: './src',
	testMatch: '**/*.e2e.ts',
	outputDir: './.e2e/test-results',
	fullyParallel: true,
	forbidOnly: CI,
	retries: CI ? 1 : 0,
	workers: CI ? 2 : undefined,
	reporter: CI
		? [['list'], ['html', { open: 'never', outputFolder: '.e2e/playwright-report' }]]
		: [['list']],
	expect: { timeout: 10_000 },
	use: {
		baseURL: env.baseUrl,
		locale: 'en-US',
		// The production build registers a PWA service worker; it would cache across tests.
		serviceWorkers: 'block',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	projects: [
		{
			name: 'full',
			testIgnore: /\.(minimal|ratelimit)\.e2e\.ts$/,
			use: { ...devices['Desktop Chrome'] }
		},
		{
			name: 'minimal',
			testMatch: /\.minimal\.e2e\.ts$/,
			use: { ...devices['Desktop Chrome'], baseURL: env.minimalBaseUrl }
		},
		{
			name: 'ratelimit',
			testMatch: /\.ratelimit\.e2e\.ts$/,
			use: { ...devices['Desktop Chrome'], baseURL: env.ratelimitBaseUrl }
		}
	],
	webServer: [
		{
			command: 'bun src/e2e/fakes/server.ts',
			url: `${env.fakesUrl}/__control/health`,
			env: { E2E_FAKES_PORT: String(env.fakesPort) },
			reuseExistingServer: false,
			stdout: 'pipe'
		},
		{
			command: 'bun src/e2e/scripts/cdp-browser.ts',
			url: `${env.browserCdpUrl}/json/version`,
			reuseExistingServer: false,
			stdout: 'pipe'
		},
		appServer({
			port: env.appPort,
			baseUrl: env.baseUrl,
			ai: true,
			email: true,
			browser: true,
			pdf: true
		}),
		appServer({
			port: env.minimalPort,
			baseUrl: env.minimalBaseUrl,
			ai: false,
			email: false,
			browser: false
		}),
		appServer({
			port: env.ratelimitPort,
			baseUrl: env.ratelimitBaseUrl,
			ai: false,
			email: true,
			browser: false,
			rateLimits: true
		})
	]
});
