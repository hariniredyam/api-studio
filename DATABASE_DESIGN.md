# API Testing Platform - Database Design

## Purpose
Store the history of API requests made through the platform.

## Table: request_history

| Column | Data Type | Purpose |
|---|---|---|
| id | SERIAL PRIMARY KEY | Unique request ID |
| method | VARCHAR(10) | GET, POST, PUT, DELETE |
| url | TEXT | API endpoint URL |
| status_code | INTEGER | HTTP response status |
| response_time_ms | INTEGER | Response time in milliseconds |
| created_at | TIMESTAMP | Date and time of the request |

## Main Features
- Send API requests.
- Display response status and body.
- Store request history for later viewing.