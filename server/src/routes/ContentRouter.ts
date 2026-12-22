import { Request, Response, Router } from "express";
import { authMiddleware } from "../middleware/authMiddleware";
import { ContentIdSchema, ContentSchema, ReorderSchema } from "../types/Schemas";
import { ContentModel } from "../db/db";
import { ProcessTags } from "../utils/ProcessTag";
import { QdrantDelete, QdrantSearch, QdrantUpsertPoints } from "../utils/QdrantProcessing";

export const ContentRouter = Router();

ContentRouter.post('/', authMiddleware, async (req: Request, res: Response) => {
    try {
        const { success, data, error } = ContentSchema.safeParse(req.body);
        if (!success) {
            res.status(411).json({
                message: "Error in inputs",
                errors: error.errors,
            });
            return;
        }
        // The id is also the id of the search vector. Without this check, a save that reuses
        // someone else's id would overwrite their vector before the database refused it.
        if (await ContentModel.exists({ contentId: data.contentId })) {
            res.status(409).json({ message: "A resource with this ID already exists" });
            return;
        }

        await ProcessTags(data.tags);

        const maxContent = await ContentModel.findOne({ userId: req.userId }).sort({ position: -1 });
        const position = maxContent ? maxContent.position + 1 : 0;

        await ContentModel.create({
            contentId: data.contentId,
            link: data.link,
            type: data.type,
            title: data.title,
            tags: data.tags,
            createdAt: data.createdAt,
            position,
            metadata: data.metadata,
            extractedMetadata: data.extractedMetadata,
            userId: req.userId,
        });

        try {
            await QdrantUpsertPoints(data, req.userId)
        } catch (indexError) {
            // A resource that cannot be found by search is not saved: take it back out
            await ContentModel.deleteOne({ contentId: data.contentId, userId: req.userId });
            throw indexError;
        }
        res.status(200).json({
            content: {
                link: data.link,
                type: data.type,
                title: data.title,
                tags: data.tags,
                contentId: data.contentId,
                createdAt: data.createdAt
            },
        });

    } catch (e) {
        console.error("Content request failed:", e);
        res.status(500).json({
            message: "Internal Server Error",
        });
    }
});

ContentRouter.get('/', authMiddleware, async (req: Request, res: Response) => {
    try {

        const allContent = await ContentModel.find({
            userId: req.userId,
        })
            .populate("userId", "username")
            .populate("tags", "title");

        res.status(200).json({
            allContent,
        });
    } catch (e) {
        console.error("Content request failed:", e);
        res.status(500).json({
            message: "Internal Server Error",
        });
    }
});

ContentRouter.delete('/', authMiddleware, async (req: Request, res: Response) => {
    try {
        const { success, data, error } = ContentIdSchema.safeParse(req.body);
        if (!success) {
            res.status(400).json({
                message: "Content ID is required for deletion",
                errors: error.errors,
            });
            return;
        }
        const { contentId } = data;

        // Only the owner's resource: the vector is removed by id alone, so check before touching it
        const owned = await ContentModel.exists({ contentId, userId: req.userId });
        if (!owned) {
            res.status(404).json({
                message: "Content not found or you're not authorized to delete it",
            });
            return;
        }

        await QdrantDelete(contentId)
        await ContentModel.deleteOne({
            contentId: contentId,
            userId: req.userId,
        });
        res.status(200).json({
            message: "Deleted",
        });
    } catch (e) {
        console.error("Content request failed:", e);
        res.status(500).json({
            message: "Internal Server Error",
        });
    }
});

ContentRouter.put('/', authMiddleware, async (req: Request, res: Response) => {
    try {
        const { success, data, error } = ContentSchema.safeParse(req.body);

        if (!success) {
            res.status(411).json({
                message: "Error in inputs",
                errors: error.errors,
            });
            return;
        }

        const contentId = data.contentId;
        const updatedContent = await ContentModel.findOneAndUpdate(
            {
                contentId: contentId,
                userId: req.userId,
            },
            {
                link: data.link,
                type: data.type,
                title: data.title,
                tags: data.tags,
                extractedMetadata: data.extractedMetadata,
            },
            { new: true }
        );

        if (!updatedContent) {
            res.status(404).json({
                message: "Content not found or you're not authorized to update it",
            });
            return;
        }

        await QdrantUpsertPoints(data, req.userId)
        res.status(200).json({
            message: "Content updated successfully",
            updatedContent,
        });
    } catch (e) {
        console.error("Error updating content:", e);
        res.status(500).json({
            message: "Internal Server Error",
        });
    }
});

ContentRouter.put('/reorder', authMiddleware, async (req: Request, res: Response) => {
    try {
        const { success, data, error } = ReorderSchema.safeParse(req.body);
        if (!success) {
            res.status(400).json({ message: "Positions array is required", errors: error.errors });
            return;
        }
        const { positions } = data;
        if (positions.length === 0) {
            res.status(200).json({ message: "Order updated successfully" });
            return;
        }

        const bulkOps = positions.map((p) => ({
            updateOne: {
                filter: {
                    contentId: p.contentId,
                    userId: req.userId
                },
                update: { $set: { position: p.position } }
            }
        }));

        await ContentModel.bulkWrite(bulkOps);

        res.status(200).json({ message: "Order updated successfully" });
    } catch (e) {
        console.error("Error reordering content:", e);
        res.status(500).json({
            message: "Internal Server Error",
        });
    }
});

ContentRouter.post('/search', authMiddleware, async (req, res) => {
    try {
        const searchQuery = req.body.search
        if (!searchQuery) {
            res.status(400).json({ message: "Search query is required" });
            return;
        }

        const qdrantIds = await QdrantSearch(searchQuery, req.userId) as string[];

        const documents = await ContentModel.find({
            contentId: { $in: qdrantIds }
        });

        const searchResults = qdrantIds.map(id => {
            const doc = documents.find(d => d.contentId === id);
            if (!doc) return null;
            return {
                contentId: doc.contentId,
                title: doc.title,
                link: doc.link,
                type: doc.type,
                tags: doc.tags,
                createdAt: doc.createdAt,
                extractedMetadata: doc.extractedMetadata,
            };
        }).filter(Boolean);

        res.status(200).json({
            search: searchResults || []
        });
    } catch (e) {
        console.error("Error searching content:", e);
        res.status(500).json({
            message: "Internal Server Error",
        });
    }
})
