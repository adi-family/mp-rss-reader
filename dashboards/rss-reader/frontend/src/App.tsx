import { Route, Routes } from "react-router-dom";
import RssReader from "./pages/RssReader";

export default function App() {
  return (
    <Routes>
      <Route path="*" element={<RssReader />} />
    </Routes>
  );
}
