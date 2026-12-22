import { Request, Response, Router } from "express";
import { AuthSchema } from "../types/Schemas";
import dotenv from "dotenv";
import { UsersModel } from "../db/db";
import { authMiddleware, SESSION_LENGTH } from "../middleware/authMiddleware";
import { connectGoogle, findByEmail, findByLogin, isEmail, readConnectToken, sameText } from "../utils/accounts";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

dotenv.config();
const salt_rounds = 10;
export const UserRouter = Router();

const USES_GOOGLE = "This email already has an account that signs in with Google. Continue with Google.";

UserRouter.post("/register", async (req: Request, res: Response) => {
  try {
    const { success, data, error } = AuthSchema.safeParse(req.body);
    if (!success) {
      res.status(411).json({
        message: "Error in inputs",
        errors: error.errors,
      });
      return;
    }

    // An email is one address however it is capitalised, and one address is one account
    const username = isEmail(data.username) ? data.username.toLowerCase() : data.username;
    if (isEmail(username)) {
      const existing = await findByEmail(username);
      if (existing.some((user) => user.password)) {
        res.status(403).json({ message: "User already exists." });
        return;
      }
      if (existing.length > 0) {
        res.status(409).json({ message: USES_GOOGLE, code: "google_account" });
        return;
      }
    }

    const hashPass = await bcrypt.hash(data.password, salt_rounds);
    await UsersModel.create({
      username,
      password: hashPass,
    });
    console.log(`[Register] New user created: ${username}`);
    res.status(200).json({
      message: "User Created in DB",
    });
  } catch (error) {
    console.error('[Register] Error:', error);
    // @ts-ignore
    if (error.code === 11000) {
      res.status(403).json({
        message: "User already exists.",
      });
    } else {
      res.status(500).json({
        message: "Internal Server Error.",
      });
    }
  }
});

UserRouter.post("/login", async (req: Request, res: Response) => {
  try {
    const { success, data, error } = AuthSchema.safeParse(req.body);
    if (!success) {
      res.status(411).json({
        message: "Error in inputs",
        errors: error.errors,
      });
      return;
    }

    const existingUser = await findByLogin(data.username);
    if (!existingUser) {
      console.warn(`[Login] User not found: ${data.username}`);
      res.status(404).json({
        message: "User doesn't exist, please sign up",
      });
      return;
    }
    if (!existingUser.password) {
      res.status(401).json({
        message: "This account signs in with Google. Continue with Google.",
        code: "google_account",
      });
      return;
    }

    const match = await bcrypt.compare(data.password, existingUser.password);
    if (!match) {
      console.warn(`[Login] Password mismatch for user: ${data.username}`);
      res.status(401).json({
        message: "Password incorrect, please try again",
      });
      return;
    }

    // Sent when the person came back from a Google sign-in that matched this account's email.
    // The password above and that token together prove both sign-ins are the same person.
    let connected = false;
    if (req.body.connectToken !== undefined) {
      const google = readConnectToken(req.body.connectToken);
      if (!google) {
        res.status(400).json({
          message: "The Google sign-in has expired. Continue with Google again.",
          code: "connect_expired",
        });
        return;
      }
      const sameAddress = [existingUser.username, existingUser.email].some((value) => value && sameText(google.email).test(value));
      const otherGoogle = existingUser.googleId && existingUser.googleId !== google.googleId;
      if (!sameAddress || otherGoogle || !(await connectGoogle(existingUser, google))) {
        res.status(409).json({
          message: "That Google account cannot be connected to this account.",
          code: "connect_refused",
        });
        return;
      }
      connected = true;
      console.log(`[Login] Google connected to ${existingUser.username}`);
    }

    const token = jwt.sign(
      {
        id: existingUser._id,
      },
      process.env.JWT_SECRET! as string,
      { expiresIn: SESSION_LENGTH }
    );
    res.status(200).json({
      message: "Login Succesful, token set",
      token: token,
      connected,
    });
  } catch (error) {
    console.error('[Login] Error:', error);
    res.status(500).json({
      message: "Internal Server Error",
    });
    return;
  }
});

/** Who is signed in. A token for an account that no longer exists is not a sign-in. */
UserRouter.get("/me", authMiddleware, async (req: Request, res: Response) => {
  try {
    const user = await UsersModel.findById(req.userId);
    if (!user) {
      res.status(401).json({ message: "This account no longer exists. Please sign in again." });
      return;
    }
    res.status(200).json({
      username: user.username,
      name: user.name ?? null,
      email: user.email ?? (isEmail(user.username) ? user.username : null),
      hasPassword: !!user.password,
      hasGoogle: !!user.googleId,
    });
  } catch (error) {
    console.error('[Me] Error:', error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});
