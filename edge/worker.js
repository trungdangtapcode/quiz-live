export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:') {
      url.protocol = 'https:';
      return Response.redirect(url.href, 308);
    }
    url.protocol = 'http:';
    return env.QUIZ.fetch(new Request(url, request));
  }
};
