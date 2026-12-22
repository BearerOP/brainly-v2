import express from 'express'
import dotenv from 'dotenv'
import { UserRouter } from './routes/UserRouter'
import { ContentRouter } from './routes/ContentRouter'
import { BrainRouter } from './routes/BrainRouter'
import { GoogleAuthRouter } from './routes/GoogleAuthRouter'
import { ExtractRouter } from './routes/ExtractRouter'
import cors from 'cors'
import { connectDb } from './db/db'
dotenv.config()

const PORT = process.env.PORT || 3000

const app = express()
app.set('trust proxy', 1)

// The site calls the API on its own origin (Vercel forwards /v1 and /api here), so CORS only
// matters for local development and any extra origins named in CORS_ORIGINS (comma-separated).
const extraOrigins = (process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean)
app.use(cors({
    origin: ['https://query.bearerop.in', 'http://localhost:5173', 'http://localhost:8080', 'http://localhost:4173', ...extraOrigins]
}))
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ extended: true, limit: '50mb' }))

// Every route below reads or writes the database. Wait for the connection here, and say so when it
// cannot be made, so one failed attempt costs one request and not every request after it.
app.use(['/v1', '/api/auth'], async (_req, res, next) => {
    try {
        await connectDb()
        next()
    } catch {
        res.status(503).json({ message: "Query can't reach its database right now. Please try again in a moment." })
    }
})

app.use('/v1/user', UserRouter) 
app.use('/v1/content', ContentRouter)
app.use('/v1/brain', BrainRouter)
app.use('/api/auth', GoogleAuthRouter)
app.use('/v1/extract', ExtractRouter)

app.get('/', (req, res) => {
    res.status(200).json({
        message: "Brainly backend is up and running 🚀"
    })
})

app.listen(PORT)