import React from "react"
import { createRoot } from "react-dom/client"
import App from "./App"
import "./globals.css"

const root = document.getElementById("root")!
createRoot(root).render(<App />)
