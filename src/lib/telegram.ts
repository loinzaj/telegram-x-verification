/**
 * Server-only Telegram Bot API client and webhook types (Phase 8).
 * The bot token comes from server environment variables only.
 */

import { timingSafeEqual } from "node:crypto";

export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: { id: number; type: string };
  text?: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export class TelegramBotClient {
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(token: string, fetchFn: typeof fetch = fetch) {
    if (!token.trim()) throw new Error("TELEGRAM_BOT_TOKEN is not configured.");
    this.token = token.trim();
    this.fetchFn = fetchFn;
  }

  async sendMessage(
    chatId: number,
    text: string,
    buttons?: InlineKeyboardButton[][],
  ): Promise<void> {
    await this.call("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      ...(buttons
        ? { reply_markup: { inline_keyboard: buttons } }
        : {}),
    });
  }

  async getChatBio(chatId: number): Promise<string | null> {
    const response = await this.fetchFn(
      `https://api.telegram.org/bot${this.token}/getChat`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chatId }),
        cache: "no-store",
      },
    );
    if (!response.ok) return null;
    const data = (await response.json().catch(() => null)) as
      | { result?: { bio?: string } }
      | null;
    return data?.result?.bio ?? null;
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await this.call("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  }

  private async call(method: string, body: Record<string, unknown>): Promise<void> {
    const response = await this.fetchFn(
      `https://api.telegram.org/bot${this.token}/${method}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      },
    );
    if (!response.ok) {
      // Never include the token or request URL in errors/logs.
      throw new Error(`Telegram Bot API ${method} failed with HTTP ${response.status}.`);
    }
  }
}

/** Constant-time check for X-Telegram-Bot-Api-Secret-Token. */
export function isValidTelegramWebhookSecret(
  provided: string | null,
  expected: string | undefined,
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
