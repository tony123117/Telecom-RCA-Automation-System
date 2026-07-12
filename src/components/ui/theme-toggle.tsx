import React, { useEffect, useState } from 'react'

const THEME_KEY = 'theme'

export default function ThemeToggle() {
    const [theme, setTheme] = useState<'light' | 'dark' | 'system'>(() => {
        try {
            const v = localStorage.getItem(THEME_KEY)
            return (v as any) ?? 'system'
        } catch {
            return 'system'
        }
    })

    useEffect(() => {
        const apply = (t: string) => {
            const root = document.documentElement
            if (t === 'system') {
                const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
                root.setAttribute('data-theme', prefersDark ? 'dark' : 'light')
            } else {
                root.setAttribute('data-theme', t)
            }
        }

        try {
            localStorage.setItem(THEME_KEY, theme)
        } catch { }

        apply(theme)
    }, [theme])

    const toggle = () => {
        setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
    }

    return (
        <button className="theme-toggle" onClick={toggle} aria-pressed={theme === 'dark'}>
            {theme === 'dark' ? '🌙 Dark' : '☀️ Light'}
        </button>
    )
}
