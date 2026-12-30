import { pgTable, text, timestamp, uuid, jsonb, customType, unique } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

// Custom type for PostGIS geometry
const geometry = customType<{ data: string }>({
  dataType() {
    return 'geometry(GEOMETRY, 4326)';
  },
});

/**
 * Custom type for vector embeddings.
 * Currently assumed to use text-embedding-ada-002 => 1536 dimensions.
 * Switching to models like text-embedding-3-large (3072) requires a migration.
 */
const vector = customType<{ data: number[] }>({
  dataType() {
    return 'vector(1536)';
  },
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique(), // Enforced unique for user identity
  role: text('role').default('viewer'),
  selectedModel: text('selected_model'),
  systemPrompt: text('system_prompt'),
  clerkUserId: text('clerk_user_id').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  avatarUrl: text('avatar_url'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  username: text('username'),
  phoneNumber: text('phone_number'),
  metadata: jsonb('metadata'),
});

export const chats = pgTable('chats', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull().default('Untitled Chat'),
  visibility: text('visibility').default('private'),
  path: text('path'),
  sharePath: text('share_path'),
  shareableLinkId: uuid('shareable_link_id').defaultRandom().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const locations = pgTable('locations', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  chatId: uuid('chat_id').references(() => chats.id, { onDelete: 'cascade' }),
  geojson: jsonb('geojson').notNull(),
  geometry: geometry('geometry'),
  name: text('name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  chatId: uuid('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  embedding: vector('embedding'),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const chatParticipants = pgTable('chat_participants', {
  id: uuid('id').primaryKey().defaultRandom(),
  chatId: uuid('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role').notNull().default('collaborator'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  // Prevent duplicate participants in the same chat
  chatUserUnique: unique('chat_participants_chat_user_unique').on(t.chatId, t.userId),
}));

export const systemPrompts = pgTable('system_prompts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  prompt: text('prompt').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const visualizations = pgTable('visualizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  chatId: uuid('chat_id').references(() => chats.id, { onDelete: 'cascade' }),
  type: text('type').notNull().default('map_layer'),
  data: jsonb('data').notNull(),
  geometry: geometry('geometry'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const calendarNotes = pgTable('calendar_notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  chatId: uuid('chat_id').references(() => chats.id, { onDelete: 'cascade' }),
  date: timestamp('date', { withTimezone: true }).notNull(),
  content: text('content').notNull(),
  locationTags: jsonb('location_tags'),
  userTags: text('user_tags').array(),
  mapFeatureId: text('map_feature_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  chatId: uuid('chat_id').references(() => chats.id, { onDelete: 'cascade' }),
  storagePath: text('storage_path').notNull(),
  mime: text('mime'),
  status: text('status').default('pending'), // pending | processing | complete | error
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const documentChunks = pgTable('document_chunks', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  chunkText: text('chunk_text').notNull(),
  embedding: vector('embedding'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const legendGeoOAuthTokens = pgTable('legend_geo_oauth_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }).unique(),
  clerkUserId: text('clerk_user_id').notNull(),
  generation: text('generation').notNull(),
  tokens: text('tokens'),
  codeVerifier: text('code_verifier'),
  state: text('state'),
  clientInformation: text('client_information'),
  clientRedirectUri: text('client_redirect_uri'),
  discoveryState: jsonb('discovery_state'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const skyfiOAuthTokens = pgTable('skyfi_oauth_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }).unique(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  tokenExpiry: timestamp('token_expiry', { withTimezone: true }),
  clientId: text('client_id'),
  clientSecret: text('client_secret'),
  redirectUri: text('redirect_uri'),
  codeVerifier: text('code_verifier'),
  state: text('state'),
  registrationClientUri: text('registration_client_uri'),
  registrationAccessToken: text('registration_access_token'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  chats: many(chats),
  messages: many(messages),
  calendarNotes: many(calendarNotes),
  chatParticipants: many(chatParticipants),
  systemPrompts: many(systemPrompts),
  locations: many(locations),
  visualizations: many(visualizations),
  promptGenerationJobs: many(promptGenerationJobs),
  documents: many(documents),
  skyfiOAuthToken: one(skyfiOAuthTokens),
  legendGeoOAuthToken: one(legendGeoOAuthTokens),
}));

export const legendGeoOAuthTokensRelations = relations(legendGeoOAuthTokens, ({ one }) => ({
  user: one(users, {
    fields: [legendGeoOAuthTokens.userId],
    references: [users.id],
  }),
}));

export const skyfiOAuthTokensRelations = relations(skyfiOAuthTokens, ({ one }) => ({
  user: one(users, {
    fields: [skyfiOAuthTokens.userId],
    references: [users.id],
  }),
}));

export const chatsRelations = relations(chats, ({ one, many }) => ({
  user: one(users, {
    fields: [chats.userId],
    references: [users.id],
  }),
  messages: many(messages),
  calendarNotes: many(calendarNotes),
  participants: many(chatParticipants),
  locations: many(locations),
  visualizations: many(visualizations),
  documents: many(documents),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  chat: one(chats, {
    fields: [messages.chatId],
    references: [chats.id],
  }),
  user: one(users, {
    fields: [messages.userId],
    references: [users.id],
  }),
  location: one(locations, {
    fields: [messages.locationId],
    references: [locations.id],
  }),
}));

export const chatParticipantsRelations = relations(chatParticipants, ({ one }) => ({
  chat: one(chats, {
    fields: [chatParticipants.chatId],
    references: [chats.id],
  }),
  user: one(users, {
    fields: [chatParticipants.userId],
    references: [users.id],
  }),
}));

export const systemPromptsRelations = relations(systemPrompts, ({ one }) => ({
  user: one(users, {
    fields: [systemPrompts.userId],
    references: [users.id],
  }),
}));

export const locationsRelations = relations(locations, ({ one, many }) => ({
  user: one(users, {
    fields: [locations.userId],
    references: [users.id],
  }),
  chat: one(chats, {
    fields: [locations.chatId],
    references: [chats.id],
  }),
  messages: many(messages),
}));

export const visualizationsRelations = relations(visualizations, ({ one }) => ({
  user: one(users, {
    fields: [visualizations.userId],
    references: [users.id],
  }),
  chat: one(chats, {
    fields: [visualizations.chatId],
    references: [chats.id],
  }),
}));

export const promptGenerationJobs = pgTable('prompt_generation_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  domain: text('domain').notNull(),
  status: text('status').notNull().default('pending'), // pending | processing | complete | error
  resultPrompt: text('result_prompt'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const promptGenerationJobsRelations = relations(promptGenerationJobs, ({ one }) => ({
  user: one(users, {
    fields: [promptGenerationJobs.userId],
    references: [users.id],
  }),
}));

export const calendarNotesRelations = relations(calendarNotes, ({ one }) => ({
  user: one(users, {
    fields: [calendarNotes.userId],
    references: [users.id],
  }),
  chat: one(chats, {
    fields: [calendarNotes.chatId],
    references: [chats.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  user: one(users, {
    fields: [documents.userId],
    references: [users.id],
  }),
  chat: one(chats, {
    fields: [documents.chatId],
    references: [chats.id],
  }),
  chunks: many(documentChunks),
}));

export const documentChunksRelations = relations(documentChunks, ({ one }) => ({
  document: one(documents, {
    fields: [documentChunks.documentId],
    references: [documents.id],
  }),
}));
