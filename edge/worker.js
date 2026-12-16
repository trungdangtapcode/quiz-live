export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:') {
      url.protocol = 'https:';
      return Response.redirect(url.href, 308);
    }
    url.protocol = 'http:';
    const response = await env.QUIZ.fetch(new Request(url, request));
    // Older in-memory rooms still toggle the legend by ID. Keep an inert target
    // until those rooms restart with the current screen assets.
    if (url.pathname === '/screen' && response.ok) {
      return new HTMLRewriter().on('#boost-key', {
        element(node) { node.replace('<template id="boost-key"></template>', { html: true }); }
      }).transform(response);
    }
    return response;
  }
};
