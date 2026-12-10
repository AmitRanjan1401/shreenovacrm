function unavailable() {
  return Response.json(
    { code: 'CRM_API_UNAVAILABLE', message: 'The CRM API is not connected.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}

export { unavailable as GET, unavailable as POST, unavailable as PATCH, unavailable as DELETE };
