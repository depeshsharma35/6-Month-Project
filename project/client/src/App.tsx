import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import Admin from "@/pages/Admin";
import { useEffect, useState } from "react";
import { Route, Switch } from "wouter";
import { AuthDialog } from "./components/AuthDialog";
import ErrorBoundary from "./components/ErrorBoundary";
import { registerLoginHandler } from "./const";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";

function Router() {
  return <Switch>
    <Route path="/admin" component={Admin}/>
    <Route path="/" component={Home}/>
    <Route path="/404" component={NotFound}/>
    <Route component={NotFound}/>
  </Switch>;
}

function AuthHost() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    registerLoginHandler(() => setOpen(true));
  }, []);

  return <AuthDialog open={open} onClose={() => setOpen(false)} />;
}

export default function App() {
  return <ErrorBoundary><ThemeProvider defaultTheme="light"><TooltipProvider><Toaster/><AuthHost/><Router/></TooltipProvider></ThemeProvider></ErrorBoundary>;
}