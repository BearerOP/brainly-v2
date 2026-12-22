import { Request, Response, Router } from "express";
import { AuthSchema } from "../types/Schemas";
import dotenv from "dotenv";
import { UsersModel } from "../db/db";
import { SESSION_LENGTH } from "../middleware/authMiddleware";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

dotenv.config();
const salt_rounds = 10;
export const UserRouter = Router();


UserRouter.post("/register", async (req: Request, res: Response) => {
  try {
    const { success, data, error } = AuthSchema.safeParse(req.body);
    if (!success) {
      res.status(411).json({
        message: "Error in inputs",
        errors: error.errors,
      });
    } else {
      const hashPass = await bcrypt.hash(data.password, salt_rounds);

      await UsersModel.create({
        username: data.username,
        password: hashPass,
      });
      console.log(`[Register] New user created: ${data.username}`);
      res.status(200).json({
        message: "User Created in DB",
      });
    }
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
    } else {
      const existingUser = await UsersModel.findOne({
        username: data.username,
      });
      if (existingUser) {
        if (!existingUser.password) {
          res.status(401).json({
            message: "This account uses Google login. Please sign in with Google.",
          });
          return;
        }
        const match = await bcrypt.compare(
          data.password,
          existingUser.password
        );
        if (match) {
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
          });
          return;
        } else {
          console.warn(`[Login] Password mismatch for user: ${data.username}`);
          res.status(401).json({
            message: "Password incorrect, please try again",
          });
          return;
        }
      } else {
        console.warn(`[Login] User not found: ${data.username}`);
        res.status(404).json({
          message: "User doesn't exist, please sign up",
        });
        return;
      }
    }
  } catch (error) {
    res.status(500).json({
      message: "Internal Server Error",
    });
    return;
  }
});
