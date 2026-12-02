import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// VITE_ARTIFACT=1 builds the copy that is published as a Claude artifact: relative asset URLs
// (the frame has no fixed path) and a memory router (src/app/env.ts).
const artifact = !!process.env.VITE_ARTIFACT

// A group also takes the dependencies of what it matches (rolldown's default). The 3D packages
// depend on React, so the React group must win (highest priority) or React ends up in the 3D chunk.
const pkg = (names: string) => new RegExp(`[\\\\/]node_modules[\\\\/](${names})[\\\\/]`)

export default defineConfig({
  plugins: [react()],
  // VITE_BASE for a site served from a subfolder
  base: artifact ? './' : (process.env.VITE_BASE ?? '/'),
  // nothing is copied into a build from outside src: no public folder
  publicDir: false,
  build: {
    // the 3D libraries are one large chunk by nature
    chunkSizeWarningLimit: 1400,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // React and the router: in every page, changes only on an upgrade
            { name: 'react', test: pkg('react|react-dom|react-router|react-router-dom|scheduler'), priority: 40 },
            // the 3D libraries
            { name: 'three', test: pkg('three|three-stdlib|@react-three|postprocessing|n8ao'), priority: 30 },
          ],
        },
      },
    },
  },
})
