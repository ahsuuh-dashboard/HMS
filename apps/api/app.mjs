import process from "node:process";
import express from "express";
import { configureVercelApp } from "./dist/vercel-app.js";

export default configureVercelApp(express(), process.env);
