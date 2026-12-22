import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import path from "path";
import { randomUUID } from "crypto";
import { put } from "@vercel/blob";
import { isPublicHttpUrl } from "./urls";

const s3Client = new S3Client({
    region: process.env.AWS_REGION || "ap-south-1",
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || "",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
    },
});

/**
 * Saves an image and returns its public address. Uses Vercel Blob when the
 * project has a store linked (BLOB_READ_WRITE_TOKEN is set), otherwise S3.
 */
async function store(fileName: string, body: Buffer, contentType: string): Promise<string> {
    const prefix = process.env.AWS_S3_PREFIX || "previews/";
    const key = `${prefix}${fileName}`;

    if (process.env.BLOB_READ_WRITE_TOKEN) {
        const blob = await put(key, body, { access: "public", contentType });
        return blob.url;
    }

    const bucket = process.env.AWS_S3_BUCKET || "querysecondbrain";
    await s3Client.send(
        new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: contentType,
        })
    );

    const region = process.env.AWS_REGION || "ap-south-1";
    const encodedKey = key.split('/').map(segment => encodeURIComponent(segment)).join('/');
    return `https://${bucket}.s3.${region}.amazonaws.com/${encodedKey}`;
}

export async function uploadImageFromUrl(imageUrl: string): Promise<string | null> {
    // The address comes from the saved page's own markup, so it is checked like any other link
    if (!imageUrl || !isPublicHttpUrl(imageUrl)) return null;

    try {
        const response = await fetch(imageUrl, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) {
            console.error(`[S3Uploader] Failed to fetch image: ${response.statusText}`);
            return null;
        }

        const buffer = Buffer.from(await response.arrayBuffer());
        const contentType = response.headers.get("content-type") || "image/jpeg";

        const extension = path.extname(new URL(imageUrl).pathname) || ".jpg";
        const fileName = `${randomUUID()}${extension}`;
        const publicUrl = await store(fileName, buffer, contentType);

        console.log(`[S3Uploader] Successfully uploaded to: ${publicUrl}`);
        return publicUrl;

    } catch (error) {
        console.error("[S3Uploader] Error uploading image:", error);
        return null;
    }
}

export async function uploadImageFromBase64(base64Data: string, mimeType: string): Promise<string | null> {
    if (!base64Data) return null;

    try {
        // Strip out the data:image/xxx;base64, prefix if present
        const base64Content = base64Data.includes("base64,")
            ? base64Data.split("base64,")[1]
            : base64Data;

        const buffer = Buffer.from(base64Content, 'base64');

        const extension = mimeType.split('/')[1] || "jpg";
        const fileName = `${randomUUID()}.${extension}`;
        const publicUrl = await store(fileName, buffer, mimeType);

        console.log(`[S3Uploader] Successfully uploaded base64 to: ${publicUrl}`);
        return publicUrl;

    } catch (error) {
        console.error("[S3Uploader] Error uploading base64 image:", error);
        return null;
    }
}
