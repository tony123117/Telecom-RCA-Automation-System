import React from 'react'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { getRouter } from './router'
import { startInstance } from './start'


const rootElement = document.getElementById('root')
if (rootElement) {
    const root = createRoot(rootElement)
    const router = getRouter()

        ; (async () => {
            if (startInstance) {
                try {
                    const startOptions = await startInstance.getOptions()
                    startOptions.serializationAdapters = startOptions.serializationAdapters ?? []
                        // expose to any code expecting the Start options on window
                        ; (window as any).__TSS_START_OPTIONS__ = startOptions
                    if (startOptions.defaultSsr !== undefined) {
                        router.options.defaultSsr = startOptions.defaultSsr
                    }
                    if (startOptions.serializationAdapters?.length) {
                        (router as any).update({
                            serializationAdapters: [
                                ...((router.options as any).serializationAdapters ?? []),
                                ...startOptions.serializationAdapters,
                            ],
                        })
                    }
                } catch (e) {
                    console.error('Error initializing startInstance options', e)
                }
            }

            root.render(
                <StrictMode>
                    <RouterProvider router={router} />
                </StrictMode>,
            )
        })()
}
