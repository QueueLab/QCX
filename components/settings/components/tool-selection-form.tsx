"use client";

import { useState, useEffect } from "react";
import type { UseFormReturn } from "react-hook-form";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { startSkyfiConnection, getSkyfiConnectionStatus, disconnectSkyfi } from "@/lib/actions/skyfi";
import { startLegendGeoConnection, getLegendGeoConnectionStatus, disconnectLegendGeo } from "@/lib/actions/legend-geo";
import { saveSelectedModel } from "@/lib/actions/users";
import { Earth, Orbit, ShieldCheck, Loader2, Globe2 } from "lucide-react";
import { useToast } from "@/components/ui/hooks/use-toast";
import { cn } from "@/lib/utils";

interface ToolSelectionFormProps {
  form: UseFormReturn<any>;
}

const tools = [
  {
    id: "QCX-Terra",
    name: "QCX-Terra",
    description: "Geospatial foundational model for planetary insights.",
    icon: Earth,
    badge: "Recommended",
    badgeVariant: "default" as const,
  },
  {
    id: "SkyFi",
    name: "SkyFi",
    description: "On-demand satellite imagery and Earth intelligence analytics.",
    icon: Orbit,
    badge: "Satellite",
    badgeVariant: "secondary" as const,
  },
  {
    id: "Legend Geo",
    name: "Legend Geo",
    description: "Search geospatial imagery through Legend Geo's authenticated MCP server.",
    icon: Globe2,
    badge: "MCP",
    badgeVariant: "secondary" as const,
  },
];

export function ToolSelectionForm({ form }: ToolSelectionFormProps) {
  const selectedModel = form.watch("selectedModel");
  const { toast } = useToast();
  const [skyfiConnected, setSkyfiConnected] = useState(false);
  const [legendGeoConnected, setLegendGeoConnected] = useState(false);
  const [skyfiBudget, setSkyfiBudget] = useState<string | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  const connectLegendGeoAfterSelection = async () => {
    setIsConnecting(true);
    try {
      const saved = await saveSelectedModel("Legend Geo");
      if (!saved.success) throw new Error(saved.error || "Could not save the Legend Geo plugin selection.");
      const status = await getLegendGeoConnectionStatus();
      setLegendGeoConnected(status.connected);
      if (status.connected) return;
      const result = await startLegendGeoConnection();
      if (result.authRequired) {
        window.location.href = `/sign-in?redirect_url=${encodeURIComponent(window.location.href)}`;
        return;
      }
      if (result.error) throw new Error(result.error);
      if (result.url) window.location.href = result.url;
    } catch (error: any) {
      toast({ title: "Legend Geo Connection Error", description: error.message || "Could not connect to Legend Geo.", variant: "destructive" });
    } finally {
      setIsConnecting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function loadStatus() {
      if (selectedModel === "SkyFi" || selectedModel === "Legend Geo") {
        setLoadingStatus(true);
        try {
          if (selectedModel === "SkyFi") {
            const status = await getSkyfiConnectionStatus();
            if (cancelled) return;
            setSkyfiConnected(status.connected);
            setSkyfiBudget(status.budget || null);
          } else {
            const status = await getLegendGeoConnectionStatus();
            if (cancelled) return;
            setLegendGeoConnected(status.connected);
          }
        } catch (err) {
          console.error("Failed to load plugin connection status:", err);
        } finally {
          if (!cancelled) setLoadingStatus(false);
        }
      }
    }
    loadStatus();
    return () => { cancelled = true; };
  }, [selectedModel]);

  return (
    <FormField
      control={form.control}
      name="selectedModel"
      render={({ field }) => (
        <FormItem className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <FormLabel className="text-base font-semibold">Planetary Plugin</FormLabel>
            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
              <span className="text-sm text-muted-foreground whitespace-nowrap">Quick Select:</span>
              <Select onValueChange={(value) => { field.onChange(value); if (value === "Legend Geo") void connectLegendGeoAfterSelection(); }} value={field.value}>
                <SelectTrigger className="w-full sm:w-[180px]">
                  <SelectValue placeholder="Select plugin" />
                </SelectTrigger>
                <SelectContent>
                  {tools.map((tool) => {
                    const Icon = tool.icon;
                    return (
                      <SelectItem key={tool.id} value={tool.id}>
                        <div className="flex items-center gap-2">
                          <Icon className="h-4 w-4" />
                          <span>{tool.name}</span>
                        </div>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          </div>
          <FormControl>
            <RadioGroup
              onValueChange={(value) => { field.onChange(value); if (value === "Legend Geo") void connectLegendGeoAfterSelection(); }}
              value={field.value}
              className="space-y-3"
            >
              {tools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <FormItem key={tool.id} className="space-y-0">
                    <FormControl>
                      <RadioGroupItem
                        value={tool.id}
                        id={tool.id}
                        className="peer sr-only"
                      />
                    </FormControl>
                    <FormLabel htmlFor={tool.id} className="cursor-pointer">
                      <Card className="border-2 transition-all peer-data-[state=checked]:border-primary">
                        <CardContent className="p-4 flex items-start gap-4">
                          <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                            <Icon className="h-5 w-5" />
                          </div>
                          <div className="flex-1 space-y-1">
                            <div className="flex items-center gap-2">
                              <h4 className="font-medium">{tool.name}</h4>
                              <Badge variant={tool.badgeVariant}>
                                {tool.badge}
                              </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground">
                              {tool.description}
                            </p>
                          </div>
                        </CardContent>
                      </Card>
                    </FormLabel>
                  </FormItem>
                );
              })}
            </RadioGroup>
          </FormControl>
          <FormDescription>
            Select the plugin that will power your planetary copilot.
            Different plugins have different capabilities and performance
            characteristics.
          </FormDescription>
          <FormMessage />

          {selectedModel === "Legend Geo" && (
            <Card className="mt-4 border-2 border-primary/20 bg-muted/20">
              <CardContent className="p-4 space-y-4">
                <div className="flex items-center gap-2 text-primary font-semibold">
                  <Globe2 className="h-5 w-5" />
                  <h4>Legend Geo Connection</h4>
                </div>
                {loadingStatus ? (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm py-2">
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> Checking MCP authorization...
                  </div>
                ) : legendGeoConnected ? (
                  <div className="flex items-center gap-4 p-4 border rounded-xl bg-emerald-500/10 border-emerald-500/20">
                    <ShieldCheck className="h-8 w-8 text-emerald-600" />
                    <p className="flex-1 text-sm">Legend Geo is connected for your account.</p>
                    <Button type="button" variant="destructive" size="sm" disabled={isDisconnecting} onClick={async () => {
                      setIsDisconnecting(true);
                      try {
                        const result = await disconnectLegendGeo();
                        if (!result.success) throw new Error("Could not disconnect Legend Geo.");
                        setLegendGeoConnected(false);
                      } catch (error: any) {
                        toast({ title: "Disconnection Error", description: error.message, variant: "destructive" });
                      } finally { setIsDisconnecting(false); }
                    }}>Disconnect</Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">Authorize QCX to use your Legend Geo account. Authentication is handled by Legend Geo via MCP OAuth; QCX stores your tokens encrypted for your account.</p>
                    <Button type="button" disabled={isConnecting} onClick={async () => {
                      setIsConnecting(true);
                      try {
                        const result = await startLegendGeoConnection();
                        if (result.authRequired) {
                          window.location.href = `/sign-in?redirect_url=${encodeURIComponent(window.location.href)}`;
                          return;
                        }
                        if (result.error) throw new Error(result.error);
                        if (result.url) window.location.href = result.url;
                      } catch (error: any) {
                        toast({ title: "Connection Error", description: error.message || "Could not connect to Legend Geo.", variant: "destructive" });
                        setIsConnecting(false);
                      }
                    }}>
                      {isConnecting ? <><Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />Connecting...</> : "Connect Legend Geo"}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {selectedModel === "SkyFi" && (
            <Card className="mt-4 border-2 border-primary/20 bg-muted/20">
              <CardContent className="p-4 space-y-4">
                <div className="flex items-center gap-2 text-primary font-semibold">
                  <Orbit className="h-5 w-5 motion-safe:animate-pulse" />
                  <h4>SkyFi Account Connection</h4>
                </div>
                {loadingStatus ? (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm py-2">
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
                    Checking SkyFi connection status...
                  </div>
                ) : skyfiConnected ? (
                  <div className="space-y-4">
                    <div className="flex items-center gap-4 p-4 border rounded-xl bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="h-10 w-10 shrink-0" />
                      <div className="flex-1 space-y-1">
                        <p className="font-semibold text-foreground">SkyFi Account Linked</p>
                        {skyfiBudget ? (
                          <div className="text-xs text-muted-foreground font-mono bg-card p-2 rounded-lg max-h-[100px] overflow-y-auto">
                            {skyfiBudget}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">Successfully authenticated and ready to query satellite imagery.</p>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={isDisconnecting}
                        onClick={async () => {
                          setIsDisconnecting(true);
                          try {
                            const res = await disconnectSkyfi();
                            if (res.success) {
                              setSkyfiConnected(false);
                              setSkyfiBudget(null);
                              toast({
                                title: "SkyFi Disconnected",
                                description: "Your SkyFi account has been disconnected.",
                              });
                            } else {
                              throw new Error(res.error);
                            }
                          } catch (err: any) {
                            toast({
                              title: "Disconnection Error",
                              description: err.message || "Failed to disconnect SkyFi.",
                              variant: "destructive",
                            });
                          } finally {
                            setIsDisconnecting(false);
                          }
                        }}
                      >
                        {isDisconnecting ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />
                            Disconnecting...
                          </>
                        ) : (
                          "Disconnect"
                        )}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                      Connect your SkyFi account to search existing satellite imagery, task new captures, and manage Areas of Interest (AOIs) directly from your chats.
                    </p>
                    <Button
                      type="button"
                      disabled={isConnecting}
                      className="bg-[#000000] hover:bg-[#333333] text-white flex items-center gap-2 px-6 py-5 text-base font-semibold"
                      onClick={async () => {
                        setIsConnecting(true);
                        try {
                          const res = await startSkyfiConnection();
                          if (res.authRequired) {
                            window.location.href = `/sign-in?redirect_url=${encodeURIComponent(window.location.href)}`;
                            return;
                          }
                          if (res.error) {
                            throw new Error(res.error);
                          }
                          if (res.url) {
                            window.location.href = res.url;
                          }
                        } catch (err: any) {
                          toast({
                            title: "Connection Error",
                            description: err.message || "Failed to initiate SkyFi connection.",
                            variant: "destructive",
                          });
                          setIsConnecting(false);
                        }
                      }}
                    >
                      {isConnecting ? (
                        <>
                          <Loader2 className="h-5 w-5 motion-safe:animate-spin mr-2" />
                          <span>Initiating OAuth...</span>
                        </>
                      ) : (
                        <>
                          <Orbit className="h-5 w-5 mr-2" />
                          <span>Connect SkyFi Account</span>
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </FormItem>
      )}
    />
  );
}
