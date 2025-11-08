/**
 * Welcome to Cloudflare Workers! This is your first worker.
 *
 * - Run `npm run dev` in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run `npm run deploy` to publish your worker
 *
 * Bind resources to your worker in `wrangler.jsonc`. After adding bindings, a type definition for the
 * `Env` object can be regenerated with `npm run cf-typegen`.
 *
 * Learn more at https://developers.cloudflare.com/workers/
 */

import { createYoga, createSchema } from 'graphql-yoga';
import { z } from 'zod';

interface Env {
	DEEPSEEK_API_KEY: string;
	CORS_ORIGIN?: string;
}

type Message = { role: 'system' | 'user' | 'assistant'; content: string };

const typeDefs = /* GraphQL */ `
	type Usage {
		promptTokens: Int
		completionTokens: Int
		totalTokens: Int
	}
	type ChatResponse {
		content: String!
		usage: Usage
	}
	input MessageInput {
		role: String!
		content: String!
	}
	type Query {
		ping: String!
	}
	type Mutation {
		chat(model: String = "deepseek-chat", messages: [MessageInput!]!): ChatResponse!
	}
`;

const resolvers = {
	Query: { ping: () => 'pong' },
	Mutation: {
		async chat(_: any, args: { model: string; messages: Message[] }, ctx: { env: Env }) {
			try {
				const { model, messages } = z
					.object({
						model: z.string(),
						messages: z.array(
							z.object({
								role: z.enum(['system', 'user', 'assistant']),
								content: z.string().min(1),
							})
						),
					})
					.parse(args);

				const apiKey = ctx.env.DEEPSEEK_API_KEY;
				if (!apiKey) throw new Error('Missing DEEPSEEK_API_KEY in environment.');

				const resp = await fetch('https://api.deepseek.com/chat/completions', {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${apiKey}`,
						'Content-Type': 'application/json',
					},
					body: JSON.stringify({ model, messages, temperature: 0.7 }),
				});

				if (!resp.ok) {
					const text = await resp.text();
					throw new Error(`DeepSeek API error: ${resp.status} ${text}`);
				}

				const json = await resp.json();
				const content = json.choices?.[0]?.message?.content ?? '';
				const usage = json.usage ?? null;

				return {
					content,
					usage: usage && {
						promptTokens: usage.prompt_tokens ?? null,
						completionTokens: usage.completion_tokens ?? null,
						totalTokens: usage.total_tokens ?? null,
					},
				};
			} catch (err: any) {
				console.error('❌ chat resolver error:', err);
				throw new Error(err.message || 'Unexpected error.');
			}
		},
	},
};

const yoga = createYoga<{ env: Env }>({
	schema: createSchema({ typeDefs, resolvers }),
	graphqlEndpoint: '/graphql',
	context: ({ request, env }) => ({ env }), // ✅ 必须传入
});

export default {
	async fetch(req: Request, env: Env, ctx: ExecutionContext) {
		const origin = env.CORS_ORIGIN || 'https://ningdeng.site';
		const res = await yoga.fetch(req, { env });
		const headers = new Headers(res.headers);
		headers.set('Access-Control-Allow-Origin', origin);
		headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
		headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
		return new Response(res.body, { status: res.status, headers });
	},
};
