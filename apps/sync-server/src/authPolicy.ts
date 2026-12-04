/** API paths are private by default except for the login/session endpoints. */
export function isProtectedApiPath(url: string): boolean {
	const pathname = url.split('?', 1)[0]
	const isAuthEndpoint = pathname === '/api/auth' || pathname.startsWith('/api/auth/')
	return pathname.startsWith('/api/') && !isAuthEndpoint
}
