import jwt from "jsonwebtoken";
import { ContentModel, LinksModel, UsersModel } from "../db/db";
import { QdrantMoveUser } from "./QdrantProcessing";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (value: string) => EMAIL.test(value);

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Matches a stored value whatever its capitals: an email is the same address in any case. */
export const sameText = (value: string) => new RegExp(`^${escapeRegex(value)}$`, "i");

/** Every account that uses this email, as its username (password sign-ups) or its email (Google sign-ins). */
export const findByEmail = (email: string) =>
    UsersModel.find({ $or: [{ username: sameText(email) }, { email: sameText(email) }] });

/** The account someone means when they type this into the sign-in form: a username, or an account's email. */
export const findByLogin = async (login: string) => {
    if (!isEmail(login)) return UsersModel.findOne({ username: login });
    const matches = await findByEmail(login);
    // A password can only open an account that has one
    return matches.find((user) => user.password) ?? matches[0] ?? null;
};

/** A password account for this email that Google has not been connected to yet. */
export const findUnconnectedAccount = async (email: string) =>
    (await findByEmail(email)).find((user) => user.password && !user.googleId) ?? null;

export interface GoogleIdentity {
    googleId: string;
    email: string;
    name?: string;
}

const CONNECT_PURPOSE = "connect-google";

/**
 * Proof that someone just signed in with this Google account, for the sign-in form to hand back
 * with a password. It carries no user id, so it cannot be used as a sign-in itself.
 */
export const signConnectToken = (google: GoogleIdentity) =>
    jwt.sign({ purpose: CONNECT_PURPOSE, ...google }, process.env.JWT_SECRET!, { expiresIn: "10m" });

export const readConnectToken = (token: unknown): GoogleIdentity | null => {
    if (typeof token !== "string" || !token) return null;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET!) as Record<string, unknown>;
        if (decoded.purpose !== CONNECT_PURPOSE) return null;
        if (typeof decoded.googleId !== "string" || typeof decoded.email !== "string") return null;
        return {
            googleId: decoded.googleId,
            email: decoded.email,
            name: typeof decoded.name === "string" ? decoded.name : undefined,
        };
    } catch {
        return null;
    }
};

/** The account that signs in with this Google identity, made on first use. */
export const findOrCreateGoogleAccount = async (google: GoogleIdentity, refreshToken?: string | null) => {
    let user = await UsersModel.findOne({ googleId: google.googleId });

    if (!user) {
        // An account that already carries this email and has no password cannot belong to anyone else
        user = (await findByEmail(google.email)).find((found) => !found.password && !found.googleId) ?? null;
        if (user) {
            user.googleId = google.googleId;
        } else {
            const baseUsername = google.name || google.email.split("@")[0] || "user";
            const taken = await UsersModel.findOne({ username: baseUsername });
            user = new UsersModel({
                username: taken ? `${baseUsername}_${Math.random().toString(36).substring(2, 7)}` : baseUsername,
                email: google.email.toLowerCase(),
                googleId: google.googleId,
            });
        }
    }

    if (google.name && !user.name) user.name = google.name;
    if (refreshToken) user.refreshToken = refreshToken;
    if (user.isNew || user.isModified()) await user.save();
    return user;
};

type Account = NonNullable<Awaited<ReturnType<typeof findByLogin>>>;

/**
 * Makes Google a second way into a password account. Only call this when both were proven in the
 * same request: the password matched, and the connect token came from a Google sign-in.
 *
 * A Google-only account made earlier for the same person is folded in: its saved links move over
 * and it is removed, so the person ends up with one account. Returns false when that Google
 * account is someone's separate account with its own password.
 */
export const connectGoogle = async (account: Account, google: GoogleIdentity) => {
    const stray = await UsersModel.findOne({ googleId: google.googleId });

    if (stray && !stray._id.equals(account._id)) {
        if (stray.password) return false;

        if (await ContentModel.exists({ userId: stray._id })) {
            // Vectors first: if this fails, nothing has moved yet
            await QdrantMoveUser(stray._id.toString(), account._id.toString());
            await ContentModel.updateMany({ userId: stray._id }, { $set: { userId: account._id } });
        }
        await LinksModel.deleteMany({ userId: stray._id });
        await UsersModel.deleteOne({ _id: stray._id });
        if (!account.refreshToken && stray.refreshToken) account.refreshToken = stray.refreshToken;
    }

    account.googleId = google.googleId;
    if (!account.email) account.email = google.email.toLowerCase();
    if (!account.name && google.name) account.name = google.name;
    await account.save();
    return true;
};
