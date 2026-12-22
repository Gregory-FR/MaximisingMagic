import { buildServer } from './app.ts'

const port = Number(process.env.PORT) || 3000
buildServer().listen(port, () => console.log(`Maximising Magic on http://localhost:${port}`))
