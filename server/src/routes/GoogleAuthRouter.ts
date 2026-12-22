import { Router } from "express";
import { OAuth2Client } from "google-auth-library";
import { UsersModel } from "../db/db";
import { SESSION_LENGTH } from "../middleware/authMiddleware";
import { findOrCreateGoogleAccount, findUnconnectedAccount, readConnectToken, signConnectToken } from "../utils/accounts";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";

dotenv.config();

const client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URL
);

export const GoogleAuthRouter = Router();

GoogleAuthRouter.get("/google", (req, res) => {
    const url = client.generateAuthUrl({
        access_type: "offline",
        scope: ["profile", "email"],
        prompt: "consent"
    });
    res.redirect(url);
});

GoogleAuthRouter.get("/callback/google", (req, res) => {
    (async () => {
        const { code } = req.query;
        if (!code) {
            return res.status(400).json({ message: "No code provided" });
        }

        try {
            const { tokens } = await client.getToken(code as string);
            client.setCredentials(tokens);

            const ticket = await client.verifyIdToken({
                idToken: tokens.id_token!,
                audience: process.env.GOOGLE_CLIENT_ID
            });

            const payload = ticket.getPayload();
            if (!payload) {
                return res.status(500).json({ message: "Failed to get user payload" });
            }

            const { sub: googleId, email, name, email_verified } = payload;
            const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
            // Accounts are matched by email, so an address Google has not confirmed cannot be trusted
            if (!email || email_verified === false) {
                return res.redirect(`${frontendUrl}/login?google=unverified`);
            }
            const google = { googleId, email, name };

            // One person, one account. When a password account already uses this address, Google is
            // connected to it instead of opening a second, empty account. The person gives that
            // account's password once, so nobody can claim an account by registering someone's email first.
            if (await findUnconnectedAccount(email)) {
                return res.redirect(`${frontendUrl}/login?connect=${signConnectToken(google)}`);
            }

            const user = await findOrCreateGoogleAccount(google, tokens.refresh_token);

            const accessToken = jwt.sign(
                { id: user._id },
                process.env.JWT_SECRET!,
                { expiresIn: SESSION_LENGTH }
            );

            res.redirect(`${frontendUrl}/auth-callback?token=${accessToken}`);

        } catch (error) {
            console.error("Google Auth Error:", error);
            res.status(500).json({ message: "Authentication failed" });
        }
    })();
});

/**
 * The other answer to the connect question: keep Google as its own account. Takes the proof of
 * the Google sign-in back and signs that Google account in.
 */
GoogleAuthRouter.post("/google/separate", (req, res) => {
    (async () => {
        const google = readConnectToken(req.body?.connectToken);
        if (!google) {
            return res.status(400).json({
                message: "The Google sign-in has expired. Continue with Google again.",
                code: "connect_expired",
            });
        }
        try {
            const user = await findOrCreateGoogleAccount(google);
            const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET!, { expiresIn: SESSION_LENGTH });
            res.json({ token });
        } catch (error) {
            console.error("Google separate sign-in error:", error);
            res.status(500).json({ message: "Authentication failed" });
        }
    })();
});

GoogleAuthRouter.post("/refresh", (req, res) => {
    (async () => {
        const { refreshToken } = req.body;
        if (!refreshToken) return res.status(401).json({ message: "Refresh token required" });

        try {
            const user = await UsersModel.findOne({ refreshToken });
            if (!user) return res.status(403).json({ message: "Invalid refresh token" });

            client.setCredentials({ refresh_token: refreshToken });
            const { credentials } = await client.refreshAccessToken();

            const newAccessToken = jwt.sign(
                { id: user._id },
                process.env.JWT_SECRET!,
                { expiresIn: SESSION_LENGTH }
            );

            res.json({ accessToken: newAccessToken });
        } catch (error) {
            res.status(403).json({ message: "Failed to refresh token" });
        }
    })();
});
