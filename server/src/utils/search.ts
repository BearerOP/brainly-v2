import { ContentModel } from "../db/db";
import { QdrantSearch } from "./QdrantProcessing";

// The vector store always returns its nearest neighbours, however far away they are, so every
// search used to return the whole library. Scores from Cohere's embed-english-v3.0 are low and
// close together. Measured on a real library: unrelated searches peak near 0.19, links from
// the same field that are not a match sit at 0.20-0.31, and real matches start around 0.28.
// So a vector hit has to clear a floor and also stay close to the best hit of that search.
const MIN_SCORE = 0.25;
const SHARE_OF_BEST = 0.8;

// How much a match on the words themselves adds to a link's rank
const WORD_MATCH_WEIGHT = 0.35;
const MAX_RESULTS = 20;

const STOP_WORDS = new Set([
    "a", "an", "and", "are", "about", "at", "by", "for", "from", "how", "i", "in", "is", "it",
    "me", "my", "of", "on", "or", "that", "the", "this", "to", "what", "with",
]);
const LINK_NOISE = new Set(["http", "https", "www", "com", "html", "htm", "php"]);

const tokenize = (text: string): string[] =>
    text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

/** Edit distance, given up on once it passes `limit`. */
const editDistance = (a: string, b: string, limit: number): number => {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
            best = Math.min(best, current[j]);
        }
        if (best > limit) return limit + 1;
        previous = current;
    }
    return previous[b.length];
};

/** How well one search word matches a link's words: 1 exact, 0.8 start of a word, 0 none. */
const wordMatch = (word: string, tokens: Set<string>): number => {
    if (tokens.has(word)) return 1;
    if (word.length >= 3) {
        for (const token of tokens) {
            if (token.startsWith(word)) return 0.8;
        }
    }
    return 0;
};

/** Whether a link has a word that is the search word with a small typo. Longer words only, same first letter. */
const typoMatch = (word: string, tokens: Set<string>): boolean => {
    const allowed = word.length >= 10 ? 2 : word.length >= 6 ? 1 : 0;
    if (!allowed) return false;
    for (const token of tokens) {
        if (token[0] === word[0] && editDistance(word, token, allowed) <= allowed) return true;
    }
    return false;
};

/** The words a link can be found by: its title, tags, address and the short fields the AI filled in. */
const linkTokens = (doc: any): Set<string> => {
    const meta = doc.extractedMetadata || {};
    const fields: unknown[] = [
        doc.title,
        doc.type,
        ...(doc.tags || []).map((tag: any) => tag.title),
        meta.main_topic,
        meta.platform,
        meta.author,
        meta.source_type,
        ...(meta.topics || []),
        ...(meta.keywords || []),
        ...(meta.categories || []),
        ...(Array.isArray(meta.entities) ? meta.entities.map((entity: any) => entity?.name) : []),
    ];
    const tokens = new Set<string>();
    for (const field of fields) {
        if (typeof field === "string") tokenize(field).forEach((token) => tokens.add(token));
    }
    if (typeof doc.link === "string") {
        tokenize(doc.link).filter((token) => !LINK_NOISE.has(token)).forEach((token) => tokens.add(token));
    }
    return tokens;
};

/**
 * Searches one person's library by meaning and by words.
 * A link is returned when every search word is found in it (also as the start of a word, or
 * with a small typo), or when its meaning is close enough to the search. The rest is left out.
 */
export const searchContent = async (query: string, userId: string) => {
    // Meaning. If the embedding service is down, the word search still answers.
    const vectorSearch = QdrantSearch(query, userId).catch((error) => {
        console.error("[search] Vector search failed, using word search only:", error);
        return null;
    });
    const [documents, hits] = await Promise.all([ContentModel.find({ userId }).lean(), vectorSearch]);
    if (documents.length === 0) return [];

    const vectorScores = new Map<string, number>();
    let cutoff = Infinity;
    if (hits) {
        hits.forEach((hit) => vectorScores.set(hit.id, hit.score));
        const best = hits.length ? hits[0].score : 0;
        cutoff = Math.max(MIN_SCORE, best * SHARE_OF_BEST);
    }

    // Words
    const words = tokenize(query).filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
    const tokens = documents.map((doc) => (words.length ? linkTokens(doc) : new Set<string>()));
    const matches = documents.map((_, index) => words.map((word) => wordMatch(word, tokens[index])));
    // A word no link contains is probably misspelt, so for that word alone a near miss counts.
    // A word that some link does contain is taken as typed: "shopping" must not find "shipping".
    words.forEach((word, wordIndex) => {
        if (matches.some((match) => match[wordIndex] > 0)) return;
        matches.forEach((match, index) => {
            if (typoMatch(word, tokens[index])) match[wordIndex] = 0.6;
        });
    });

    const ranked = documents.map((doc, index) => {
        const vector = vectorScores.get(doc.contentId) ?? 0;
        const found = matches[index];
        const wordScore = found.length && found.every((match) => match > 0)
            ? found.reduce((sum, match) => sum + match, 0) / found.length
            : 0;
        return { doc, vector, wordScore, rank: vector + wordScore * WORD_MATCH_WEIGHT };
    }).filter((entry) => entry.wordScore > 0 || entry.vector >= cutoff);

    ranked.sort((a, b) => b.rank - a.rank);

    return ranked.slice(0, MAX_RESULTS).map(({ doc }) => ({
        contentId: doc.contentId,
        title: doc.title,
        link: doc.link,
        type: doc.type,
        tags: doc.tags,
        createdAt: doc.createdAt,
        extractedMetadata: doc.extractedMetadata,
    }));
};
