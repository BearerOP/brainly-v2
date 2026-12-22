import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import dotenv from 'dotenv'
dotenv.config()

/** How long a sign-in lasts, for password and Google sign-ins alike. The site signs the person out when it ends. */
export const SESSION_LENGTH = '7d'

export const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ message: "Authorization header missing or invalid" });
        return;
    }

    const token = authHeader.split(' ')[1];

    if (!token) {
        res.status(401).json({ message: "Token missing" });
        return;
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { id?: unknown };
        // A token signed with our secret but without a user id is not a sign-in
        if (typeof decoded.id !== 'string' || !/^[a-f0-9]{24}$/i.test(decoded.id)) {
            res.status(403).json({ message: "Cannot verify user. Token rejected" });
            return;
        }
        req.userId = decoded.id;
        next();
    } catch (error) {
        res.status(403).json({ message: "Cannot verify user. Token rejected" });
        return;
    }
}