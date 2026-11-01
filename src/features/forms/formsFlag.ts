/** User Task forms are behind a build flag until the feature is complete. Off by default. */
export const FORMS_ENABLED: boolean = import.meta.env.VITE_FORMS === 'true';
