import mongoose, { model, Schema, Types } from "mongoose";
import dotenv from "dotenv";

dotenv.config();

/** Why the driver could not pick a server, one line per host, for the log. Never the connection string. */
const describeFailure = (error: unknown) => {
  const { message, reason } = error as { message?: string; reason?: { servers?: Map<string, { error?: Error }> } };
  const hosts = [...(reason?.servers ?? [])].map(([host, server]) => `${host}: ${server.error?.message ?? "no answer"}`);
  return [message ?? String(error), ...hosts].join(" | ");
};

let opening: ReturnType<typeof mongoose.connect> | null = null;

/**
 * The database connection, opened once per server instance. A failed attempt is forgotten, so the next
 * request tries again: an instance whose first attempt failed used to stay broken for as long as it lived,
 * and every request it served waited ten seconds and failed. Once open, the driver keeps it open by itself.
 */
export const connectDb = () => {
  opening ??= mongoose.connect(process.env.MONGO_URL!, { serverSelectionTimeoutMS: 8000 }).catch((error) => {
    opening = null;
    console.error("MongoDB connection failed:", describeFailure(error));
    throw error;
  });
  return opening;
};

// Start now, so the first request rarely has to wait. A database that is down must not take the
// whole server with it: the routes that need it answer "try again" (see index.ts), the rest answer.
connectDb().catch(() => undefined);

const UserSchema = new Schema({
  username: { type: String, required: true, unique: true },
  // What Google calls the person. Only used to greet them
  name: { type: String },
  email: { type: String, unique: true, sparse: true },
  password: { type: String },
  googleId: { type: String, unique: true, sparse: true },
  refreshToken: { type: String },
});

export const contentTypes = ["image", "video", "article", "audio", "product", "youtube", "social", "link", "portfolio"] as const;
const ContentSchema = new Schema({
  link: {
    type: String,
    required: true,
  },
  type: { type: String, enum: contentTypes, required: true },
  title: { type: String, required: true },
  tags: [
    {
      tagId: {
        type: String,
        required: true,
      },
      title: {
        type: String,
        required: true,
      },
    },
  ],
  userId: { type: Types.ObjectId, ref: "Users", required: true },
  contentId: { type: String, required: true, unique: true },
  createdAt: { type: String },
  position: { type: Number, default: 0 },
  metadata: {
    thumbnail: String,
    favicon: String,
    description: String,
  },
  extractedMetadata: {
    summary: String,
    main_topic: String,
    key_points: [String],
    content_snippet: String,
    source_type: String,
    platform: String,
    author: String,
    published_date: String,
    language: String,
    categories: [String],
    topics: [String],
    entities: { type: Schema.Types.Mixed, default: [] },
    keywords: [String],
    intent: String,
    sentiment: String,
    source_specific: { type: Schema.Types.Mixed, default: {} },
    embedding_text: String,
    preview_image: String,
  },
});

const TagSchema = new Schema({
  title: {
    type: String,
    required: true,
    set: (a: string) => a.toLowerCase().trim(),
  },
  tagId: { type: String, required: true, unique: true },
});

const LinkSchema = new Schema({
  hash: { type: String, required: true },
  userId: { type: Types.ObjectId, ref: "Users", required: true },
});

export const UsersModel = model("Users", UserSchema);
export const ContentModel = model("Content", ContentSchema);
export const TagsModel = model("Tags", TagSchema);
export const LinksModel = model("Links", LinkSchema);
