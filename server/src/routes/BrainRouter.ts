import { Request, Response, Router } from "express";
import { authMiddleware } from "../middleware/authMiddleware";
import { ContentModel, LinksModel } from "../db/db";
import { ShareSchema } from "../types/Schemas";
import crypto from 'crypto'

export const BrainRouter = Router()

BrainRouter.post("/share", authMiddleware, async (req: Request, res: Response) => {
    try {
        const parsed = ShareSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({
                message: parsed.error.errors[0]?.message || "Error in inputs",
                errors: parsed.error.errors,
            });
            return;
        }
        const shareLink = parsed.data.share;
        const userId = req.userId as string;

        if (!shareLink) {
            await LinksModel.deleteOne({ userId });

            res.status(200).json({
                message: "Share link has been disabled.",
            });
            return;
        }

        const content = await ContentModel.findOne({ userId });

        if (!content) {
            res.status(200).json({
                message: "User has no content in SecondBrain",
            });
            return;
        }

        // Asking again returns the same link: a new one each time would break the link already sent to people
        const existing = await LinksModel.findOne({ userId });
        const hash = existing?.hash ?? crypto.createHash("sha256").update(userId! + Date.now()).digest("hex");
        if (!existing) await LinksModel.create({ hash, userId });

        res.status(200).json({
            message: `Share link enabled for ${userId}`,
            link: hash,
        });
        return;

    } catch (e) {
        console.error("Error in /share:", e);
        res.status(500).json({
            message: "Internal Server Error in /share",
        });
    }
});

/** Whether the signed-in person's collection is shared, and its link. Has to sit above "/:shareLink". */
BrainRouter.get("/share", authMiddleware, async (req: Request, res: Response) => {
    try {
        const link = await LinksModel.findOne({ userId: req.userId });
        res.status(200).json({ link: link?.hash ?? null });
    } catch (e) {
        console.error("Error in GET /share:", e);
        res.status(500).json({
            message: "Internal Server Error in /share",
        });
    }
});

BrainRouter.get("/:shareLink", async (req: Request, res: Response) => {
    const shareLink = req.params.shareLink;
    // Share links are 64 hex characters; anything else cannot be one
    if (!/^[a-f0-9]{64}$/.test(shareLink)) {
        res.status(404).json({
            message: "Could not find the collection"
        })
        return;
    }
    try {
        const collectionLink = await LinksModel.findOne({ hash: shareLink })
        if (!collectionLink) {
            res.status(404).json({
                message: "Could not find the collection"
            })
            return;
        } else {
            const content = await ContentModel.find({
                userId: collectionLink.userId.toString()
            })
                .populate('tags', 'title')
                .populate('userId', 'username')

            res.status(200).json({
                content,
                shareLink
            })
            return;
        }
    } catch (e) {
        res.status(500).json({
            message: "Internal Server Errror in /:shareLink"
        })
        return;
    }
})