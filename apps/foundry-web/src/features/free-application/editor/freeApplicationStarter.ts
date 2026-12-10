export function freeApplicationStarter(title: string, description: string) {
  return [
    { path: "App.tsx", content: `import React, {useEffect, useState} from "react";
import {getContext} from "@foundry/free-app";
import "./App.css";

export default function App() {
  const [title, setTitle] = useState(${JSON.stringify(title)});
  const [count, setCount] = useState(0);
  useEffect(() => { getContext().then(context => setTitle(context.title)); }, []);
  return <main className="app"><span>FOUNDRY</span><h1>{title}</h1><p>{${JSON.stringify(description)}}</p>
    <button onClick={() => setCount(value => value + 1)}>React · {count}</button></main>;
}
` },
    { path: "App.css", content: `*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#172126;font-family:system-ui,sans-serif}.app{max-width:900px;margin:10vh auto;padding:48px;background:white;border-radius:20px;box-shadow:0 10px 40px #1721260a}.app>span{font-size:12px;letter-spacing:.2em;color:#788689}h1{font-size:42px;letter-spacing:-.04em}p{color:#647076;line-height:1.8}button{border:0;border-radius:8px;background:#126453;color:white;padding:12px 24px;font-size:16px;cursor:pointer}@media(max-width:600px){.app{margin:24px;padding:28px}h1{font-size:30px}}` }
  ];
}

export function freeApplicationEditorPath(projectId: string, resourceId: string): string {
  return `/foundry/?${new URLSearchParams({ section: "code", projectId, freeApplicationResourceId: resourceId })}`;
}
