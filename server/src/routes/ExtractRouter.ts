import { Request, Response, Router } from "express";
import { authMiddleware } from "../middleware/authMiddleware";
import { extractMetadata, ExtractInput } from "../utils/MetadataExtractor";
import { fetchUrlContent } from "../utils/urlFetcher";
import { uploadImageFromUrl, uploadImageFromBase64 } from "../utils/S3Uploader";
import { ExtractSchema, MAX_IMAGE_BYTES } from "../types/Schemas";
import { isPublicHttpUrl, normalizeUrl } from "../utils/urls";

export const ExtractRouter = Router();

ExtractRouter.post('/', authMiddleware, async (req: Request, res: Response) => {
    try {
        const parsed = ExtractSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({
                success: false,
                message: parsed.error.errors[0]?.message || "Error in inputs",
                errors: parsed.error.errors,
            });
            return;
        }
        const { raw_content, user_tags, user_notes, image_mime_type } = parsed.data;

        // "example.com" is accepted and read as https://example.com
        const url = parsed.data.url ? normalizeUrl(parsed.data.url) : undefined;
        if (url && !isPublicHttpUrl(url)) {
            res.status(400).json({
                success: false,
                message: "Enter a valid link, such as https://example.com",
            });
            return;
        }

        const base64_image = parsed.data.base64_image?.includes("base64,")
            ? parsed.data.base64_image.split("base64,")[1]
            : parsed.data.base64_image;
        if (base64_image) {
            if (!/^[A-Za-z0-9+/=\s]+$/.test(base64_image)) {
                res.status(400).json({ success: false, message: "The image could not be read. Try another file." });
                return;
            }
            if (Math.floor(base64_image.length * 3 / 4) > MAX_IMAGE_BYTES) {
                res.status(413).json({ success: false, message: "Maximum image size is 3MB." });
                return;
            }
        }

        let fetched_content = '';
        let preview_image: string | null = null;

        if (url) {
            console.log(`[ExtractRouter] Fetching content from: ${url}`);
            const result = await fetchUrlContent(url);
            fetched_content = result.text;
            preview_image = result.ogImage;

            const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\n?#]+)/);
            if (ytMatch) {
                preview_image = `https://img.youtube.com/vi/${ytMatch[1]}/mqdefault.jpg`;
            }
        }

        if (base64_image && image_mime_type) {
            console.log(`[ExtractRouter] Direct image upload detected. MimeType: ${image_mime_type}`);
            const s3Url = await uploadImageFromBase64(base64_image, image_mime_type);
            if (s3Url) {
                preview_image = s3Url;
            }
        } else if (preview_image) {
            console.log(`[ExtractRouter] Persisting OG image to S3: ${preview_image}`);
            const s3Url = await uploadImageFromUrl(preview_image);
            if (s3Url) {
                preview_image = s3Url;
            }
        }

        const input: ExtractInput = {
            url: url ?? undefined,
            raw_content: raw_content ?? undefined,
            user_tags,
            user_notes: user_notes ?? undefined,
            fetched_content,
            image_base64: base64_image,
            image_mime_type: image_mime_type
        };

        console.log(`[ExtractRouter] Running extraction agent...`);
        const metadata = await extractMetadata(input);

        if (preview_image) {
            (metadata as any).preview_image = preview_image;
        }

        if (base64_image && !metadata.source_type) {
            metadata.source_type = 'image';
        }

        res.status(200).json({
            success: true,
            metadata,
        });

    } catch (error: any) {
        console.error('[ExtractRouter] Extraction failed:', error);

        const status = error.status || (error.response?.status === 429 ? 429 : 500);
        const message = status === 429
            ? "API rate limit exceeded. Please wait a moment and try again."
            : "Metadata extraction failed";

        res.status(status).json({
            success: false,
            message,
        });
    }
});
