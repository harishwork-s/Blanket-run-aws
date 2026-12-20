import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  ScanCommand,
  PutCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import crypto from "crypto";
import fs from "fs";

const TABLE_NAME = process.env.TABLE_NAME || "blanketrun";
const client = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(client);
const htmlPage = fs.readFileSync("./index.html", "utf8");

const jsonHeaders = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || event?.httpMethod || "GET";
  const path = event?.rawPath || event?.requestContext?.http?.path || "/";

  if (method === "OPTIONS") {
    return { statusCode: 204, headers: jsonHeaders, body: "" };
  }

  try {
    if (method === "GET" && path === "/") {
      return {
        statusCode: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
        body: htmlPage,
      };
    }

    if (method === "GET") {
      const res = await docClient.send(new ScanCommand({ TableName: TABLE_NAME }));
      return {
        statusCode: 200,
        headers: jsonHeaders,
        body: JSON.stringify({ items: res.Items || [] }),
      };
    }

    const body = event?.body ? JSON.parse(event.body) : {};
    const now = new Date().toISOString();

    if (method === "POST") {
      const item = {
        runId: body.runId || `run_${crypto.randomUUID().slice(0, 8)}`,
        location: body.location || "Coimbatore Hub",
        shelterTarget: body.shelterTarget || "Nearest Night Shelter",
        urgency: body.urgency === "CRITICAL" ? "CRITICAL" : "STANDARD",
        pickupWindow: body.pickupWindow || "Tonight, within 2 hrs",
        blankets: Math.max(1, Number(body.blankets) || 10),
        donorName: body.donorName || "Anonymous",
        contactHint: body.contactHint || "",
        status: "OPEN",
        claimedBy: null,
        createdAt: now,
        updatedAt: now,
        history: [{ action: "CREATED", by: body.donorName || "Anonymous", at: now }],
      };

      await docClient.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
      return { statusCode: 201, headers: jsonHeaders, body: JSON.stringify(item) };
    }

    if (method === "PATCH") {
      const { runId, status, claimedBy, note } = body;
      if (!runId || !status) {
        return {
          statusCode: 400,
          headers: jsonHeaders,
          body: JSON.stringify({ error: "runId and status are required" }),
        };
      }

      const logEntry = {
        action: status,
        by: claimedBy || "Volunteer",
        note: note || "",
        at: now,
      };

      // Atomic transition guard to prevent race conditions
      let condition = "attribute_exists(runId)";
      let nextClaimedBy = claimedBy ?? null;

      if (status === "CLAIMED") {
        condition = "attribute_exists(runId) AND #st = :open";
      } else if (status === "OPEN") {
        condition = "attribute_exists(runId) AND #st = :claimed";
        nextClaimedBy = null;
      } else if (status === "DELIVERED") {
        condition = "attribute_exists(runId) AND #st IN (:claimed, :open)";
      }

      const expressionAttributeNames = { "#st": "status" };
      const expressionAttributeValues = {
        ":status": status,
        ":claimedBy": nextClaimedBy,
        ":updatedAt": now,
        ":entry": [logEntry],
      };

      if (condition.includes(":open")) expressionAttributeValues[":open"] = "OPEN";
      if (condition.includes(":claimed")) expressionAttributeValues[":claimed"] = "CLAIMED";

      try {
        const res = await docClient.send(
          new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { runId },
            ConditionExpression: condition,
            UpdateExpression:
              "SET #st = :status, claimedBy = :claimedBy, updatedAt = :updatedAt, history = list_append(if_not_exists(history, :empty), :entry)",
            ExpressionAttributeNames: expressionAttributeNames,
            ExpressionAttributeValues: {
              ...expressionAttributeValues,
              ":empty": [],
            },
            ReturnValues: "ALL_NEW",
          })
        );

        return { statusCode: 200, headers: jsonHeaders, body: JSON.stringify(res.Attributes) };
      } catch (err) {
        if (err?.name === "ConditionalCheckFailedException") {
          return {
            statusCode: 409,
            headers: jsonHeaders,
            body: JSON.stringify({
              error: "Conflict: this run was already updated by another volunteer. Refreshing board.",
            }),
          };
        }
        throw err;
      }
    }

    return { statusCode: 405, headers: jsonHeaders, body: JSON.stringify({ error: "Method not allowed" }) };
  } catch (err) {
    return {
      statusCode: 500,
      headers: jsonHeaders,
      body: JSON.stringify({ error: err.message || "Internal error" }),
    };
  }
};