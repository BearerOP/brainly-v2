import { z } from "zod";
import { contentTypes } from "../db/db";
import { isHttpUrl } from "../utils/urls";

const tagSchema = z.object({
    tagId: z.string(),
    title: z
        .string()
        .toLowerCase()
        .trim()
        .max(30, { message: "Max length of tag is 30" })
        .transform((v) => v.replace(/[&\/\\#, +()$~%.'":*?<>{}]/g, '-'))
});

export const AuthSchema = z.object({
    username: z.string({ required_error: "Enter a username" }).trim()
        .min(3, { message: "Username has to be minimum of 3 letters" })
        .max(100, { message: "Username has to be maximum of 100 letters" }),
    password: z.string({ required_error: "Enter a password" })
        .min(8, { message: "Password has to be minimum of 8 letters" })
        .max(20, { message: "Password has to be maximum of 20 letters" })
})


export const ContentSchema = z.object({
    link: z.string({ required_error: "Enter a valid link" }).trim()
        .max(2048, { message: "Link is too long" })
        .refine(isHttpUrl, { message: "Enter a valid link, starting with http:// or https://" }),
    type: z.enum(contentTypes, { message: "Enter a valid type" }),
    title: z.string({ required_error: "Enter title" }).trim()
        .min(1, { message: "Enter title" })
        .max(300, { message: "Title has to be maximum of 300 letters" }),
    tags: z.array(tagSchema).max(50, { message: "A resource can have at most 50 tags" }),
    // Also the id of the search vector, and the vector store only takes UUIDs
    contentId: z.string({ required_error: "Content ID is required" }).uuid({ message: "Content ID has to be a UUID" }),
    createdAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), { message: "Enter a valid date" }),
    position: z.number().optional().default(0),
    metadata: z.object({
        thumbnail: z.string().optional(),
        favicon: z.string().optional(),
        description: z.string().optional(),
    }).optional(),
    extractedMetadata: z.object({
        summary: z.string().optional(),
        main_topic: z.string().optional(),
        key_points: z.array(z.string()).optional(),
        content_snippet: z.string().optional(),
        source_type: z.string().optional(),
        platform: z.string().optional(),
        author: z.string().nullable().optional(),
        published_date: z.string().nullable().optional(),
        language: z.string().optional(),
        categories: z.array(z.string()).optional(),
        topics: z.array(z.string()).optional(),
        entities: z.array(z.object({ name: z.string(), type: z.string() })).optional(),
        keywords: z.array(z.string()).optional(),
        intent: z.string().optional(),
        sentiment: z.string().optional(),
        source_specific: z.record(z.unknown()).optional(),
        embedding_text: z.string().optional(),
        preview_image: z.string().nullable().optional(),
    }).optional()
})

export const ContentIdSchema = z.object({
    contentId: z.string({ required_error: "Content ID is required" }).uuid({ message: "Content ID has to be a UUID" }),
})

export const ReorderSchema = z.object({
    positions: z.array(z.object({
        contentId: z.string().uuid({ message: "Content ID has to be a UUID" }),
        position: z.number().int().min(0),
    }), { required_error: "Positions array is required", invalid_type_error: "Positions array is required" })
        .max(5000, { message: "Too many positions in one request" }),
})

export const SearchSchema = z.object({
    search: z.string({ required_error: "Search query is required", invalid_type_error: "Search query is required" }).trim()
        .min(1, { message: "Search query is required" })
        .max(200, { message: "Search has to be maximum of 200 letters" }),
})

export const ShareSchema = z.object({
    share: z.boolean({ required_error: "Say whether to share: true or false", invalid_type_error: "Say whether to share: true or false" }),
})

export const imageMimeTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
// The host accepts request bodies up to 4.5 MB, and base64 makes an image a third larger
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export const ExtractSchema = z.object({
    url: z.string().trim().max(2048, { message: "Link is too long" }).optional(),
    raw_content: z.string().max(20000, { message: "Text has to be maximum of 20000 letters" }).optional(),
    user_tags: z.array(z.string().trim().max(30, { message: "Max length of tag is 30" }))
        .max(20, { message: "At most 20 tags" }).optional().default([]),
    user_notes: z.string().max(2000, { message: "Notes have to be maximum of 2000 letters" }).optional(),
    base64_image: z.string().optional(),
    image_mime_type: z.enum(imageMimeTypes, { message: "Upload a PNG, JPEG, WebP or GIF image" }).optional(),
}).refine((data) => data.url || data.raw_content || data.base64_image, {
    message: "Provide a url, raw_content, or base64_image to extract metadata from",
}).refine((data) => !data.base64_image || data.image_mime_type, {
    message: "Upload a PNG, JPEG, WebP or GIF image",
})

export type ContentType = z.infer<typeof ContentSchema>
export type TagType = z.infer<typeof tagSchema>

