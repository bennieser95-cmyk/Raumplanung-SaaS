"use client"

import type { MouseEvent } from "react"

export function focusMainContent() {
  const main = document.getElementById("main-content")
  if (!main) return false

  if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1")
  main.focus()
  return document.activeElement === main
}

export function SkipLink() {
  function skipToContent(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }
    if (focusMainContent()) event.preventDefault()
  }

  return (
    <a
      href="#main-content"
      onClick={skipToContent}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-background focus:px-4 focus:py-3 focus:text-foreground focus:shadow-lg print:!hidden"
    >
      Zum Inhalt springen
    </a>
  )
}
