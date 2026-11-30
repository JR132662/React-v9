import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { enrollmentWebhook, publicCohorts } from "./webhooks";

const http = httpRouter();

auth.addHttpRoutes(http);
http.route({ path: "/webhooks/enrollment", method: "POST", handler: enrollmentWebhook });
http.route({ path: "/public/cohorts", method: "GET", handler: publicCohorts });

export default http;
