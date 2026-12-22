import mongoose, { model, Schema, Types } from "mongoose";
import dotenv from "dotenv";

dotenv.config();
// A database that is down must not take the whole server with it: routes that need it fail, the rest answer
mongoose.connect(process.env.MONGO_URL!).catch((error) => console.error("MongoDB connection failed:", error.message));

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
